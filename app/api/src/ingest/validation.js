/**
 * Validation — JSON Schema validation for ingest payloads.
 *
 * Uses lightweight inline validation (no ajv dependency) to keep the package small.
 * Each entity type has a schema definition with required fields, types, and enums.
 */

import {
  validateSystemId,
  validateRecordsArray,
  validateDeletedIdsArray,
  validateEnvelopeOptions,
  validateRecord,
} from './validation.helpers.js';
import { vocabulary } from './vocabularies.js';

// The type lists below are the closed vocabularies, read at module init from
// their one editable source — the JSON files under
// tools/crawlers/shared/vocabularies/ (see ./vocabularies.js). Add a value
// THERE, never to a second list here or in a crawler schema. They stay exported
// so the core ontology check (src/ontology/, `npm run ontology:check`) reads the
// model from the code that enforces it: a value in the JSON that
// /ontology/core.ttl does not describe — or the other way round — fails CI.
export const PRINCIPAL_TYPES = vocabulary('principal-types');
// Hard rule (assignment-model redesign): an assignment is only ever one of the
// three universal "how" values. Everything that used to be its own type is now
// modelled differently — ownership is a Direct membership on a GroupOwnership
// resource, governance is the `governed` flag, and the old source-attribute
// types (OAuth2Grant / AppRole / AppRoleViaGroup / DirectoryRole /
// DirectoryRoleEligible) collapse to Direct/Indirect/Eligible + resourceType.
// Ingest REJECTS any other value; assignmentTypes.guard.test.js statically
// scans the crawlers so a retired type can't be reintroduced at the source.
export const ASSIGNMENT_TYPES = vocabulary('assignment-types');
// Where an assignment came from, as the source records it: a rule or birthright
// policy assigned it, it was requested, or the source just found it on the
// target system. Optional: a source that does not say leaves it out, which is
// not the same as Discovered. A closed list like assignmentType because it is a
// universal reading; the source's own word travels beside it as `originDetail`.
// Add a value to the vocabulary file AND to the CHECK in migration 082 — the
// migration's test fails when the two differ. Neither field belongs in
// ENTITY_KEY_MAP or ENTITY_SCOPE_MAP: a grant whose origin changes is the same
// row, updated.
export const ASSIGNMENT_ORIGINS = vocabulary('assignment-origins');
export const RELATIONSHIP_TYPES = vocabulary('relationship-types');
// A context member's role names (context-members roleNames): at most this many, each this long.
export const MAX_ROLE_NAMES = 20;
export const MAX_ROLE_NAME = 200;
// Principal→principal links (see migrations/057_principal_relationships.sql).
// A closed allow-list like assignmentType: ownership of an AI agent and
// sponsorship of a guest are the two responsibility links between two Principals.
// Add a value to the vocabulary file (and to the CHECK in migration 057) to
// introduce a new kind — ingest REJECTS anything else.
// SyncedFrom: principalId is a synced copy of relatedPrincipalId (the same account in two
// directories, e.g. an Entra account synced from Active Directory). Usually derived by
// the synced-accounts post-crawl job from exact anchors, but a source may state it too.
export const PRINCIPAL_RELATIONSHIP_TYPES = vocabulary('principal-relationship-types');
// Activity (migration 131, docs/architecture/usage-evidence.md): what a source saw
// happen. activityType is deliberately short: it is the vocabulary usage attribution
// reasons with, and the source's own word goes in activityDetail. Each list mirrors a
// CHECK in migration 131; the migration's test fails when the two differ.
export const ACTIVITY_TYPES = vocabulary('activity-types');
export const ACTIVITY_OUTCOMES = vocabulary('activity-outcomes');
export const OBSERVATION_KINDS = vocabulary('observation-kinds');
// Contexts: how a context came to exist, which kind of node it groups (and a
// member is), and who added a member. Mirrors the CHECKs in migration 018 (and,
// for addedBy, 105: one value scheme for members, roles and relationships —
// 'sourceOwner' is the owner a synced context's source names, which only the
// contexts ingest itself writes, on ContextRoles).
export const CONTEXT_VARIANTS = vocabulary('context-variants');
export const CONTEXT_TARGET_TYPES = vocabulary('context-target-types');
export const CONTEXT_MEMBER_ADDED_BY = vocabulary('context-member-added-by');
// The template a context falls under (ontology/core.ttl, the ia:template classes
// below ia:Context; docs/architecture/context-templates-phase-b.md). Nullable in
// the database: a synced value nobody has placed yet shows as "Other". Catalog
// (migration 117): a grouping of business roles, such as an Entra ID access
// package catalog.
export const CONTEXT_CATEGORIES = vocabulary('context-categories');
// Who answers for a context: at most one Accountable, any number Responsible.
// A context→person link, never access (migration 095 CHECK).
export const CONTEXT_ROLE_TYPES = vocabulary('context-role-types');
// Context→context links (migration 095 CHECK). SameUnitAs: two contexts are one unit
// seen through a different kind of member (its people, its accounts, its resources).
export const CONTEXT_RELATIONSHIP_TYPES = vocabulary('context-relationship-types');

// Schema definitions per entity type. Exported read-only for the core ontology
// check, which verifies every field of the core entities is described there.
export const SCHEMAS = {
  systems: {
    required: ['displayName', 'systemType'],
    fields: {
      displayName: { type: 'string', maxLength: 255 },
      systemType: { type: 'string', maxLength: 50 },
      description: { type: 'string' },
      tenantId: { type: 'string', maxLength: 255 },
      enabled: { type: 'boolean' },
      syncEnabled: { type: 'boolean' },
      // Connector-level metadata — notably `attributeDisplayNames`, the crawler's
      // rawKey -> friendly-name map for the attributes it stamps on this system's
      // principals/resources (see lib/attributeLabels.js).
      extendedAttributes: { type: 'json' },
    },
  },
  principals: {
    required: ['displayName'],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      displayName: { type: 'string', maxLength: 500 },
      email: { type: 'string', maxLength: 500 },
      accountEnabled: { type: 'boolean' },
      principalType: { type: 'string', enum: PRINCIPAL_TYPES },
      externalId: { type: 'string', maxLength: 500 },
      givenName: { type: 'string', maxLength: 255 },
      surname: { type: 'string', maxLength: 255 },
      department: { type: 'string', maxLength: 255 },
      jobTitle: { type: 'string', maxLength: 255 },
      companyName: { type: 'string', maxLength: 255 },
      employeeId: { type: 'string', maxLength: 255 },
      managerId: { type: 'uuid' },
      // A crawler knows its source's id for the manager, never our internal one,
      // so managerId is only usable by a source that already holds resolved
      // object ids (Entra). Everyone else sends the source id here and the
      // ingest resolves it in the principals namespace (normalization.js).
      managerExternalId: { type: 'string', maxLength: 500 },
      contextId: { type: 'uuid' },
      createdDateTime: { type: 'string' },
      extendedAttributes: { type: 'json' },
      // Profile photo. `photo` arrives base64-encoded (JSON has no binary
      // type) and is decoded to BYTEA on the way into Postgres — see
      // normalization.js. A crawler that looked and found none sends
      // photo: null WITH photoFetchedAt set, which is how "no photo" is
      // distinguished from "never asked".
      // 256 KB is far above a profile thumbnail (a 96x96 JPEG is a few KB) but
      // low enough that a misconfigured source can't push full-resolution
      // portraits into every row. Photos are per-principal and ride the normal
      // ingest batch, so the cap also keeps batch bodies predictable.
      photo: { type: 'base64', maxBytes: 256 * 1024 },
      photoContentType: { type: 'string', maxLength: 100 },
      photoFetchedAt: { type: 'string' },
    },
  },
  resources: {
    required: ['displayName'],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      displayName: { type: 'string', maxLength: 500 },
      description: { type: 'string' },
      resourceType: { type: 'string', maxLength: 255 },
      createdDateTime: { type: 'string' },
      modifiedDateTime: { type: 'string' },
      mail: { type: 'string', maxLength: 500 },
      visibility: { type: 'string', maxLength: 50 },
      enabled: { type: 'boolean' },
      externalId: { type: 'string', maxLength: 500 },
      contextId: { type: 'uuid' },
      isHidden: { type: 'boolean' },
      governanceResource: { type: 'boolean' },
      // On a permission: the activity types holding it allows. The crawler sets it.
      enabledActivities: { type: 'json', stringList: { maxItems: ACTIVITY_TYPES.length, maxLength: 50, allowed: ACTIVITY_TYPES } },
      extendedAttributes: { type: 'json' },
    },
  },
  'resource-assignments': {
    required: ['assignmentType'],
    // resourceId + principalId are required, but can also be supplied as
    // resourceExternalId + principalExternalId when using deterministic IDs.
    // The normalization layer converts them before they hit the database.
    requiredOneOf: [
      { fields: ['resourceId', 'resourceExternalId'] },
      { fields: ['principalId', 'principalExternalId'] },
    ],
    fields: {
      resourceId: { type: 'uuid' },
      principalId: { type: 'uuid' },
      resourceExternalId: { type: 'string', maxLength: 500 },
      principalExternalId: { type: 'string', maxLength: 500 },
      identityId: { type: 'uuid' },
      identityExternalId: { type: 'string', maxLength: 500 },
      principalType: { type: 'string', maxLength: 50 },
      assignmentType: { type: 'string', enum: ASSIGNMENT_TYPES },
      resourceType: { type: 'string', maxLength: 100 },
      governed: { type: 'boolean' },
      origin: { type: 'string', enum: ASSIGNMENT_ORIGINS },
      originDetail: { type: 'string', maxLength: 100 },
      complianceState: { type: 'string', maxLength: 50 },
      policyId: { type: 'string', maxLength: 255 },
      state: { type: 'string', maxLength: 50 },
      assignmentStatus: { type: 'string', maxLength: 50 },
      expirationDateTime: { type: 'string' },
      extendedAttributes: { type: 'json' },
    },
  },
  'resource-assignments-identity': {
    required: ['assignmentType'],
    requiredOneOf: [
      { fields: ['resourceId', 'resourceExternalId'] },
      { fields: ['identityId', 'identityExternalId'] },
    ],
    fields: {
      resourceId:          { type: 'uuid' },
      resourceExternalId:  { type: 'string', maxLength: 500 },
      identityId:          { type: 'uuid' },
      identityExternalId:  { type: 'string', maxLength: 500 },
      assignmentType:      { type: 'string', enum: ASSIGNMENT_TYPES },
      resourceType:        { type: 'string', maxLength: 100 },
      governed:            { type: 'boolean' },
      origin:              { type: 'string', enum: ASSIGNMENT_ORIGINS },
      originDetail:        { type: 'string', maxLength: 100 },
      principalType:       { type: 'string', maxLength: 50 },
      complianceState:     { type: 'string', maxLength: 50 },
      policyId:            { type: 'string', maxLength: 255 },
      state:               { type: 'string', maxLength: 50 },
      assignmentStatus:    { type: 'string', maxLength: 50 },
      expirationDateTime:  { type: 'string' },
      extendedAttributes:  { type: 'json' },
    },
  },
  'resource-relationships': {
    required: ['relationshipType'],
    requiredOneOf: [
      { fields: ['parentResourceId', 'parentExternalId'] },
      { fields: ['childResourceId', 'childExternalId'] },
    ],
    fields: {
      parentResourceId: { type: 'uuid' },
      childResourceId: { type: 'uuid' },
      parentExternalId: { type: 'string', maxLength: 500 },
      childExternalId: { type: 'string', maxLength: 500 },
      relationshipType: { type: 'string', enum: RELATIONSHIP_TYPES },
      roleName: { type: 'string', maxLength: 255 },
      roleOriginSystem: { type: 'string', maxLength: 255 },
      extendedAttributes: { type: 'json' },
    },
  },
  'principal-relationships': {
    required: ['relationshipType'],
    // principalId / relatedPrincipalId are required, but a deterministic-id
    // crawler can supply them as *ExternalId aliases instead (resolved in
    // normalization). principalId = the subject that HAS the owner/sponsor
    // (the AI agent / the guest); relatedPrincipalId = the owner / sponsor.
    requiredOneOf: [
      { fields: ['principalId', 'principalExternalId'] },
      { fields: ['relatedPrincipalId', 'relatedPrincipalExternalId'] },
    ],
    fields: {
      principalId: { type: 'uuid' },
      relatedPrincipalId: { type: 'uuid' },
      principalExternalId: { type: 'string', maxLength: 500 },
      relatedPrincipalExternalId: { type: 'string', maxLength: 500 },
      relationshipType: { type: 'string', enum: PRINCIPAL_RELATIONSHIP_TYPES },
      externalId: { type: 'string', maxLength: 500 },
      extendedAttributes: { type: 'json' },
    },
  },
  identities: {
    required: ['displayName'],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      displayName: { type: 'string', maxLength: 500 },
      email: { type: 'string', maxLength: 500 },
      department: { type: 'string', maxLength: 255 },
      jobTitle: { type: 'string', maxLength: 255 },
      companyName: { type: 'string', maxLength: 255 },
      employeeId: { type: 'string', maxLength: 255 },
      givenName: { type: 'string', maxLength: 255 },
      surname: { type: 'string', maxLength: 255 },
      primaryPrincipalId: { type: 'uuid' },
      // An Identity's manager is another IDENTITY, not an account: the column is
      // managerIdentityId and there is no managerId on "Identities".
      managerIdentityId: { type: 'uuid' },
      managerIdentityExternalId: { type: 'string', maxLength: 500 },
      contextId: { type: 'uuid' },
      extendedAttributes: { type: 'json' },
    },
  },
  'identity-members': {
    required: [],
    requiredOneOf: [
      { fields: ['identityId', 'identityExternalId'] },
      { fields: ['principalId', 'userExternalId', 'principalExternalId'] },
    ],
    fields: {
      identityId: { type: 'uuid' },
      principalId: { type: 'uuid' },
      identityExternalId: { type: 'string', maxLength: 500 },
      userExternalId: { type: 'string', maxLength: 500 },
      principalExternalId: { type: 'string', maxLength: 500 },
      displayName: { type: 'string', maxLength: 500 },
      accountType: { type: 'string', maxLength: 50 },
      isPrimary: { type: 'boolean' },
      accountEnabled: { type: 'boolean' },
      extendedAttributes: { type: 'json' },
    },
  },
  contexts: {
    required: ['displayName', 'variant', 'targetType', 'contextType'],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      variant: { type: 'string', enum: CONTEXT_VARIANTS },
      targetType: { type: 'string', enum: CONTEXT_TARGET_TYPES },
      contextType: { type: 'string', maxLength: 50 },
      contextCategory: { type: 'string', enum: CONTEXT_CATEGORIES },
      displayName: { type: 'string', maxLength: 500 },
      description: { type: 'string' },
      parentContextId: { type: 'uuid' },
      parentExternalId: { type: 'string', maxLength: 500 },
      scopeSystemId: { type: 'number' },
      sourceAlgorithmId: { type: 'uuid' },
      sourceRunId: { type: 'uuid' },
      createdByUser: { type: 'string', maxLength: 255 },
      ownerUserId: { type: 'string', maxLength: 255 },
      // A context carries both: managerId is the org unit's manager ACCOUNT,
      // managerIdentityId the same manager as a PERSON.
      managerExternalId: { type: 'string', maxLength: 500 },
      managerIdentityExternalId: { type: 'string', maxLength: 500 },
      externalId: { type: 'string', maxLength: 500 },
      directMemberCount: { type: 'number' },
      totalMemberCount: { type: 'number' },
      extendedAttributes: { type: 'json' },
    },
  },
  'context-members': {
    required: ['memberType'],
    requiredOneOf: [
      { fields: ['contextId', 'contextExternalId'] },
      { fields: ['memberId', 'memberExternalId'] },
    ],
    fields: {
      contextId: { type: 'uuid' },
      contextExternalId: { type: 'string', maxLength: 500 },
      memberType: { type: 'string', enum: CONTEXT_TARGET_TYPES },
      memberId: { type: 'uuid' },
      memberExternalId: { type: 'string', maxLength: 500 },
      addedBy: { type: 'string', enum: CONTEXT_MEMBER_ADDED_BY },
      // The member's role(s) here, in the source's words: ["Project manager"].
      roleNames: { type: 'json', stringList: { maxItems: MAX_ROLE_NAMES, maxLength: MAX_ROLE_NAME } },
    },
  },
  'governance/policies': {
    required: ['displayName'],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      resourceId: { type: 'uuid' },
      displayName: { type: 'string', maxLength: 500 },
      description: { type: 'string' },
      allowedTargetScope: { type: 'string', maxLength: 255 },
      hasAutoAddRule: { type: 'boolean' },
      hasAutoRemoveRule: { type: 'boolean' },
      hasAccessReview: { type: 'boolean' },
      allowsRequest: { type: 'boolean' },
      allowsDirectAssignment: { type: 'boolean' },
      allowsRemovalRequest: { type: 'boolean' },
      requiresApproval: { type: 'boolean' },
      hasExpiration: { type: 'boolean' },
      expiration: { type: 'json' },
      targetRule: { type: 'string' },
      participants: { type: 'json' },
      automaticRequestSettings: { type: 'json' },
      policyConditions: { type: 'json' },
      reviewSettings: { type: 'json' },
      extendedAttributes: { type: 'json' },
    },
  },
  'governance/requests': {
    required: [],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      resourceId: { type: 'uuid' },
      requestorId: { type: 'uuid' },
      requestor: { type: 'json' },
      requestType: { type: 'string', maxLength: 50 },
      requestState: { type: 'string', maxLength: 50 },
      requestStatus: { type: 'string', maxLength: 50 },
      justification: { type: 'string' },
      createdDateTime: { type: 'string' },
      completedDateTime: { type: 'string' },
      extendedAttributes: { type: 'json' },
    },
  },
  'governance/certifications': {
    required: [],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      resourceId: { type: 'uuid' },
      resourceExternalId: { type: 'string', maxLength: 500 },
      principalId: { type: 'uuid' },
      principalDisplayName: { type: 'string', maxLength: 500 },
      decision: { type: 'string', maxLength: 100 },
      justification: { type: 'string' },
      recommendation: { type: 'string', maxLength: 50 },
      reviewedBy: { type: 'uuid' },
      reviewedByDisplayName: { type: 'string', maxLength: 500 },
      reviewedDateTime: { type: 'string' },
      reviewDefinitionId: { type: 'uuid' },
      reviewInstanceId: { type: 'uuid' },
      reviewInstanceStatus: { type: 'string', maxLength: 50 },
      reviewInstanceStartDateTime: { type: 'string' },
      reviewInstanceEndDateTime: { type: 'string' },
      extendedAttributes: { type: 'json' },
    },
  },
  // PrincipalActivity — latest sign-in timestamps per principal (aggregate,
  // resourceId=AGG_RESOURCE_ID) or per (principal, app) pair (resourceId=app
  // Resources row). No history; see migrations/017_principal_activity.sql.
  'principal-activity': {
    required: ['principalId', 'activityType'],
    fields: {
      principalId: { type: 'uuid' },
      resourceId: { type: 'uuid' },
      activityType: { type: 'string', maxLength: 100 },
      lastSignInDateTime: { type: 'string' },
      lastNonInteractiveSignInDateTime: { type: 'string' },
      lastSuccessfulSignInDateTime: { type: 'string' },
      lastFailedSignInDateTime: { type: 'string' },
      signInCount: { type: 'number' },
      extendedAttributes: { type: 'json' },
    },
  },
  // ActivityObservations: what one source saw, for one actor and one target, of one
  // kind, in one period. Counted, not an event log. No id is sent: the row's id is
  // derived from its key (ingest/activityKeys.js), so collecting a period twice
  // counts once. requiredOneOf rather than required, because these must be present
  // in delta mode too: the id is made of them.
  'activity-observations': {
    required: [],
    requiredOneOf: [
      { fields: ['activityType'] },
      { fields: ['observationKind'] },
      { fields: ['lastObservedAt'] },
      { fields: ['measuredAt'] },
      // Who or what: an actor, a target, or both. Never neither.
      { fields: ['principalId', 'principalExternalId', 'actorRef', 'resourceId', 'resourceExternalId'] },
    ],
    fields: {
      principalId: { type: 'uuid' },
      principalExternalId: { type: 'string', maxLength: 500 },
      actorRef: { type: 'string', maxLength: 500 },
      resourceId: { type: 'uuid' },
      resourceExternalId: { type: 'string', maxLength: 500 },
      activityType: { type: 'string', enum: ACTIVITY_TYPES },
      activityDetail: { type: 'json' },
      outcome: { type: 'string', enum: ACTIVITY_OUTCOMES },
      observationKind: { type: 'string', enum: OBSERVATION_KINDS },
      periodStart: { type: 'string' },
      periodEnd: { type: 'string' },
      firstObservedAt: { type: 'string' },
      lastObservedAt: { type: 'string' },
      eventCount: { type: 'number' },
      measuredAt: { type: 'string' },
    },
  },
  // ActivityCoverage: what a source was able to see. Without it, the absence of
  // observations means nothing. One row per resource (or the whole system),
  // activity type and observation kind; the id is derived like an observation's.
  'activity-coverage': {
    required: [],
    requiredOneOf: [
      { fields: ['activityType'] },
      { fields: ['observationKind'] },
      { fields: ['coveredFrom'] },
      { fields: ['coveredTo'] },
    ],
    fields: {
      resourceId: { type: 'uuid' },
      resourceExternalId: { type: 'string', maxLength: 500 },
      activityType: { type: 'string', enum: ACTIVITY_TYPES },
      observationKind: { type: 'string', enum: OBSERVATION_KINDS },
      coveredFrom: { type: 'string' },
      coveredTo: { type: 'string' },
      actorsKnown: { type: 'boolean' },
      note: { type: 'string', maxLength: 1000 },
    },
  },
};

// Sentinel UUID used as resourceId on aggregate PrincipalActivity rows.
// Mirrors the DEFAULT on the migration.
export const AGG_RESOURCE_ID = '00000000-0000-0000-0000-000000000000';

// Table name mapping. v5 keeps the v4 camelCase table names (double-quoted in postgres).
export const ENTITY_TABLE_MAP = {
  'systems': 'Systems',
  'principals': 'Principals',
  'resources': 'Resources',
  'resource-assignments': 'ResourceAssignments',
  'resource-assignments-identity': 'ResourceAssignments',
  'resource-relationships': 'ResourceRelationships',
  'principal-relationships': 'PrincipalRelationships',
  'identities': 'Identities',
  'identity-members': 'IdentityMembers',
  'contexts': 'Contexts',
  'context-members': 'ContextMembers',
  'governance/policies': 'AssignmentPolicies',
  'governance/requests': 'AssignmentRequests',
  'governance/certifications': 'CertificationDecisions',
  'principal-activity': 'PrincipalActivity',
  'activity-observations': 'ActivityObservations',
  'activity-coverage': 'ActivityCoverage',
};

// Key columns per entity type
export const ENTITY_KEY_MAP = {
  'systems': ['systemType', 'tenantId'],
  'principals': ['id'],
  'resources': ['id'],
  'resource-assignments': ['resourceId', 'principalId', 'assignmentType', 'governed'],
  'resource-assignments-identity': ['resourceId', 'identityId', 'assignmentType', 'governed'],
  'resource-relationships': ['parentResourceId', 'childResourceId', 'relationshipType'],
  'principal-relationships': ['principalId', 'relatedPrincipalId', 'relationshipType'],
  'identities': ['id'],
  'identity-members': ['identityId', 'principalId'],
  'contexts': ['id'],
  'context-members': ['contextId', 'memberId'],
  'governance/policies': ['id'],
  'governance/requests': ['id'],
  'governance/certifications': ['id'],
  // PrincipalActivity is keyed on (principalId, resourceId, activityType).
  // Aggregate rows use resourceId = AGG_RESOURCE_ID; the ingest engine
  // upserts via ON CONFLICT across the composite key, so the sentinel and
  // real-resource rows coexist cleanly under one unique constraint.
  'principal-activity': ['principalId', 'resourceId', 'activityType'],
  // Actor and target are both optional, and a NULL never matches itself in a key:
  // the rows are keyed on an id derived from the whole key (ingest/activityKeys.js).
  'activity-observations': ['id'],
  'activity-coverage': ['id'],
};

// Scope filter columns per entity type (used for scoped deletes).
// `resourceType` is accepted on assignment scopes to let the full-sync reconcile
// delete partition on the resource axis (assignment-model redesign, phase 1).
// It is inert until crawlers actually send it: ingest.js only copies scope keys
// that are present in the request body, so today's crawlers (which send only
// assignmentType) get exactly the same delete as before.
export const ENTITY_SCOPE_MAP = {
  'principals': ['principalType'],
  'resources': ['resourceType'],
  'resource-assignments': ['assignmentType', 'resourceType', 'governed'],
  'resource-assignments-identity': ['assignmentType', 'resourceType', 'governed'],
  'resource-relationships': ['relationshipType'],
  // Scope full-sync reconcile by relationshipType so an Owner-only sync never
  // wipes Sponsor links (mirrors resource-relationships' HasAppOwnership split).
  'principal-relationships': ['relationshipType'],
  'contexts': ['variant', 'contextType', 'scopeSystemId', 'sourceAlgorithmId'],
  'context-members': ['contextId'],
  // One access-review round per full sync: the Entra crawler re-reads only the
  // rounds that can still change, so each upload may reconcile only its own round.
  'governance/certifications': ['reviewInstanceId'],
  // A full sync replaces one partition: one kind of observation, and for counted
  // events one period. "Sending a period again replaces it" is exactly this scope;
  // without it a day's upload would delete every other day.
  'activity-observations': ['observationKind', 'periodStart', 'activityType'],
  'activity-coverage': ['observationKind'],
};

/**
 * Validate the ingest request envelope.
 * Returns { valid: true } or { valid: false, errors: [...] }.
 */
export function validateEnvelope(body, entityType) {
  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Request body must be a JSON object'] };
  }

  const errors = [
    ...validateSystemId(body, entityType),
    ...validateRecordsArray(body),
    ...validateDeletedIdsArray(body),
    ...validateEnvelopeOptions(body),
  ];

  return { valid: errors.length === 0, errors };
}

/**
 * Validate individual records against the entity schema.
 * Returns { valid: true, warnings: [] } or { valid: false, errors: [...] }.
 */
export function validateRecords(records, entityType, idGeneration, syncMode = 'full') {
  const schema = SCHEMAS[entityType];
  if (!schema) {
    return { valid: false, errors: [`Unknown entity type: ${entityType}`] };
  }

  const errors = [];
  const maxErrors = 10; // Stop after 10 errors to avoid flooding

  for (let i = 0; i < records.length && errors.length < maxErrors; i++) {
    errors.push(...validateRecord(records[i], i, schema, entityType, idGeneration, syncMode));
  }

  if (errors.length >= maxErrors) {
    errors.push(`... and more errors (stopped after ${maxErrors})`);
  }

  return { valid: errors.length === 0, errors };
}
