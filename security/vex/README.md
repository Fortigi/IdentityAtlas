# Vulnerability assessments (OpenVEX)

`identity-atlas.openvex.json` (in this folder) is the record of every assessment
we make about a known vulnerability in IdentityAtlas or in one of its
dependencies. It is an [OpenVEX](https://github.com/openvex/spec) document, so
scanners, auditors and customers can read it without us explaining a private
format.

OpenVEX requires at least one statement, so the file does not exist until the
first assessment. Create it then, with this header, and add
`security/vex/identity-atlas.openvex.json` to `vex-documents` in `.grype.yaml`
in the same pull request:

```json
{
  "@context": "https://openvex.dev/ns/v0.2.0",
  "@id": "https://identityatlas.io/vex/identity-atlas",
  "author": "IdentityAtlas maintainers",
  "role": "Document creator",
  "timestamp": "<now, UTC>",
  "version": 1,
  "statements": [ <the first statement> ]
}
```

The image scans in `docker-publish.yml` and `image-scan.yml` read this file
through `.grype.yaml` (`vex-documents`). A finding with a `not_affected` or
`fixed` statement here no longer fails the scan; every other finding still does.
This file replaces the old ignore list in `.grype.yaml`.

## When to add a statement

A security alert on a dependency, or a scan finding, is triaged:

- **It affects IdentityAtlas** -> fix it through the security release path. Add
  an `affected` statement while the fix is underway, and change it to `fixed`
  (naming the fixed versions in `impact_statement`) when it ships.
- **It does not affect IdentityAtlas** -> add a `not_affected` statement with
  the justification and a one-sentence explanation of why.
- **Still being assessed** -> `under_investigation`, if it must be recorded
  before a decision.

Change the file only through a pull request; the review is the second pair of
eyes on the assessment. Raise the document `version` by one and update its
`timestamp` with every change. A statement is never deleted: when an
assessment changes, update its status, so the history stays in the file.

## How a statement must look

```json
{
  "vulnerability": { "name": "CVE-2026-12345" },
  "products": [
    { "@id": "pkg:oci/identity-atlas",     "subcomponents": [ { "@id": "pkg:npm/example-lib" } ] },
    { "@id": "pkg:oci/identity-atlas-web", "subcomponents": [ { "@id": "pkg:npm/example-lib" } ] }
  ],
  "status": "not_affected",
  "justification": "vulnerable_code_not_in_execute_path",
  "impact_statement": "IdentityAtlas never calls parseX(), the only function the advisory names.",
  "timestamp": "2026-12-15T12:00:00Z"
}
```

- **Products** are the images, named without a tag or registry so the statement
  covers every release and every registry: `pkg:oci/identity-atlas`,
  `pkg:oci/identity-atlas-worker`, `pkg:oci/identity-atlas-report-generator`.
  The web image is built locally as `identity-atlas-web` before it is pushed, so
  a statement on `pkg:oci/identity-atlas` must also name
  `pkg:oci/identity-atlas-web`, or the scan before publishing will not see it.
- **Subcomponents** name the package the finding is in, as a package URL
  without a version (`pkg:npm/...`, `pkg:deb/debian/...`, `pkg:nuget/...`), so
  the statement keeps applying after a patch-level bump. Add a version only
  when the assessment is true for that version alone.
- **`not_affected`** needs a `justification` (one of
  `component_not_present`, `vulnerable_code_not_present`,
  `vulnerable_code_not_in_execute_path`,
  `vulnerable_code_cannot_be_controlled_by_adversary`,
  `inline_mitigations_already_exist`) and an `impact_statement`.
- **`affected`** needs an `action_statement`: what we are doing about it.

`app/api/src/openvex.guard.test.js` checks all of this on every pull request.
