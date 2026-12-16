<#
.SYNOPSIS
    Sign-ins as activity observations (docs/architecture/usage-evidence.md).

.DESCRIPTION
    Entra ID reports sign-ins in three places, and each becomes rows for
    `ingest/activity-observations` of type SignIn:

      * a user's signInActivity            -> the account's own latest sign-in
      * /reports/servicePrincipalSignInActivities -> the same, for an application
      * /auditLogs/signIns                 -> the last sign-in of a user TO an
                                              application, one row per outcome

    All rows are kind LastKnown: the latest moment, no period and no count. The
    account's own row keeps the source's separate timestamps in activityDetail under
    fixed names, because the readers (the user page, the risk engine) use some of
    them on their own. Those names are declared once on the API side:
    SIGN_IN_DETAIL_TIMESTAMPS in app/api/src/lib/signInActivity.js.

    Every row carries measuredAt: a sign-in moment means nothing without the moment
    it was read ("no sign-in for 60 days" counts back from the measurement, not from
    today).

    Pure functions: no Graph calls, no uploads. The phases in
    EntraIDCrawler.Phases.ps1 fetch and send.
#>

# The newest of a set of moments as a UTC ISO string, or $null when none is one.
# Graph values arrive as text or, after ConvertFrom-Json, as DateTime: both are read.
function Get-EntraNewestMoment {
    [CmdletBinding()]
    param([object[]]$Moment = @())
    $newest = $null
    foreach ($value in $Moment) {
        if ($null -eq $value -or "$value" -eq '') { continue }
        $parsed = [datetimeoffset]::MinValue
        if ($value -is [datetime]) { $parsed = [datetimeoffset]$value.ToUniversalTime() }
        elseif ($value -is [datetimeoffset]) { $parsed = $value }
        elseif (-not [datetimeoffset]::TryParse("$value", [cultureinfo]::InvariantCulture,
                [System.Globalization.DateTimeStyles]::AssumeUniversal, [ref]$parsed)) { continue }
        if ($null -eq $newest -or $parsed -gt $newest) { $newest = $parsed }
    }
    if ($null -eq $newest) { return $null }
    return $newest.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
}

# One account's own latest sign-in as an observation, or $null when the detail holds
# no moment at all (an account that never signed in gets no row).
function New-EntraLastSignInRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string]$PrincipalId,
        [Parameter(Mandatory)] [string]$Source,
        [Parameter(Mandatory)] [System.Collections.IDictionary]$Timestamp,
        [Parameter(Mandatory)] [string]$MeasuredAt
    )
    $detail = [ordered]@{ source = $Source }
    foreach ($name in $Timestamp.Keys) {
        if ($Timestamp[$name]) { $detail[$name] = $Timestamp[$name] }
    }
    $newest = Get-EntraNewestMoment -Moment @($Timestamp.Values)
    if (-not $newest) { return $null }
    return @{
        principalId     = $PrincipalId
        activityType    = 'SignIn'
        observationKind = 'LastKnown'
        lastObservedAt  = $newest
        measuredAt      = $MeasuredAt
        activityDetail  = $detail
    }
}

# Maps one Graph user's signInActivity to the account's latest sign-in, or $null
# when the user has no activity timestamps (caller filters nulls).
function ConvertTo-EntraSignInActivityRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $User,
        [Parameter(Mandatory)] [string]$MeasuredAt
    )
    $sia = $User.signInActivity
    if ($null -eq $sia) { return $null }
    return New-EntraLastSignInRecord -PrincipalId $User.id -Source 'signInActivity' -MeasuredAt $MeasuredAt -Timestamp ([ordered]@{
        lastSignInDateTime               = $sia.lastSignInDateTime
        lastNonInteractiveSignInDateTime = $sia.lastNonInteractiveSignInDateTime
        lastSuccessfulSignInDateTime     = $sia.lastSuccessfulSignInDateTime
    })
}

# Maps a service principal and its matched /reports/servicePrincipalSignInActivities
# row to the application's latest sign-in, or $null when there is no activity row or
# no usable timestamp. The appId -> activity join stays in the caller. An application
# that only signs in as itself (application authentication) has signed in too: its
# moment counts for the row, where the old table left it without a last sign-in.
function ConvertTo-EntraSpActivityRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $ServicePrincipal,
        $Activity,
        [Parameter(Mandatory)] [string]$MeasuredAt
    )
    if (-not $Activity) { return $null }
    return New-EntraLastSignInRecord -PrincipalId $ServicePrincipal.id -Source 'servicePrincipalSignInActivities' -MeasuredAt $MeasuredAt -Timestamp ([ordered]@{
        lastSignInDateTime                = $Activity.lastSignInActivity.lastSignInDateTime
        lastNonInteractiveSignInDateTime  = $Activity.lastNonInteractiveSignInActivity.lastSignInDateTime
        lastApplicationAuthSignInDateTime = $Activity.applicationAuthenticationClientSignInActivity.lastSignInDateTime
        lastDelegatedClientSignInDateTime = $Activity.delegatedClientSignInActivity.lastSignInDateTime
    })
}

# Folds one /auditLogs/signIns event into the per-(user, app, outcome) aggregate
# hashtable (passed by reference and mutated in place): the newest moment per key.
# Returns $true if the event was aggregated, $false if skipped (missing
# userId/appId, or the app's service principal isn't in the index). The caller owns
# the skip counter. errorCode 0 is a successful sign-in; anything else, or none, is
# a failed one.
function Add-EntraSignInEventToAggregate {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $SignInEvent,
        [Parameter(Mandatory)] [hashtable]$Aggregate,
        [hashtable]$AppIdToSpId = @{}
    )
    if (-not $SignInEvent.userId -or -not $SignInEvent.appId) { return $false }
    $spId = $AppIdToSpId[$SignInEvent.appId]
    if (-not $spId) { return $false }
    $errorCode = $SignInEvent.status.errorCode
    $outcome = if ($null -ne $errorCode -and [int]$errorCode -eq 0) { 'Success' } else { 'Failure' }
    $key = "$($SignInEvent.userId)|$spId|$outcome"
    $entry = $Aggregate[$key]
    if (-not $entry) {
        $Aggregate[$key] = @{
            principalId    = $SignInEvent.userId
            resourceId     = $spId
            outcome        = $outcome
            lastObservedAt = $SignInEvent.createdDateTime
        }
        return $true
    }
    if ($SignInEvent.createdDateTime -gt $entry.lastObservedAt) {
        $entry.lastObservedAt = $SignInEvent.createdDateTime
    }
    return $true
}

# The aggregate built by Add-EntraSignInEventToAggregate as observation records:
# the last successful and the last failed sign-in of each user to each application.
function ConvertTo-EntraAppSignInRecords {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter(Mandatory)] [hashtable]$Aggregate,
        [Parameter(Mandatory)] [string]$MeasuredAt
    )
    $records = foreach ($entry in $Aggregate.Values) {
        @{
            principalId     = $entry.principalId
            resourceId      = $entry.resourceId
            activityType    = 'SignIn'
            outcome         = $entry.outcome
            observationKind = 'LastKnown'
            lastObservedAt  = Get-EntraNewestMoment -Moment @($entry.lastObservedAt)
            measuredAt      = $MeasuredAt
            activityDetail  = @{ source = 'signInLogs' }
        }
    }
    return , @($records | Where-Object { $_.lastObservedAt })
}

# The moment sign-ins are read from Graph, as the measuredAt of the rows built from
# that read. Its own function so a test can pin it.
function Get-EntraMeasurementMoment {
    [CmdletBinding()]
    [OutputType([string])]
    param()
    return [datetime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
}
