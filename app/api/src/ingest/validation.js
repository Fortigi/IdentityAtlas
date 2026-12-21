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
import { vocabulary, vocabularyEntries } from './vocabularies.js';

// The type lists below are the closed vocabularies, read at module init from
// their one editable source — the JSON files under
// tools/crawlers/shared/vocabularies/ (see ./vocabularies.js). Add a value
// THERE, never to a second list here or in a crawler schema. They stay exported
// so the core ontology check (src/ontology/, `npm run ontology:check`) reads the
// model from the code that enforces it: a value in the JSON that
// /ontology/core.ttl does not describe — or the other way round — fails CI.
export const PRINCIPAL_TYPES = vocabulary('principal-types');
// The same list with each value's SEMANTIC fields beside it — `nonHuman` (an
// account that is nobody's) and `riskClass` ('human' | 'agent'). They are
// required on every entry and deliberately separate, because account linking
// and risk scoring ask different questions of an account; three hand-kept lists
// used to answer them and disagreed with each other (#1887). Derive from these
// rather than re-listing types: see accountlinking/orphanQuery.js and
// riskscoring/engine.js. principalTypeSemantics.test.js fails, naming the entry
// and the field, when one is missing.
export const PRINCIPAL_TYPE_ENTRIES = vocabularyEntries('principal-types');
// Hard rule (assignment-model redesign): an assignment is only ever one of the
// three universal "how" values. Everything that used to be its own type is now
// modelled differently — ownership is a Direct membership on a GroupOwnership
// resource, governance is the `governed` flag, and the old source-attribute
// types (OAuth2Grant / AppRole / AppRoleViaGroup / DirectoryRole /
// DirectoryRoleEligible) collapse to Direct/Indirect/Eligible + resourceType.
// Ingest REJECTS any other value; assignmentTypes.guard.test.js statically
// scans the crawlers so a retired type can't be reintroduced at the source.
export const ASSIGNMENT_TYPES = vocabulary('assignment-types');

/**
 * One SQL string literal: the value in single quotes, its own quotes doubled.
 * Exported so the escaping is tested on a value that holds a quote — no closed
 * vocabulary does, and `vocabularySqlList` refuses anything that is not one.
 */
export const sqlStringLiteral = (value) => `'${String(value).replace(/'/g, "''")}'`;

/**
 * `values` as SQL text for an `IN (…)` or `ARRAY[…]` list, e.g.
 * `'Direct', 'Indirect', 'Eligible'`.
 *
 * Interpolation, not a bind parameter, because these clauses are built once at
 * module init and shared by several statements — but only ever our OWN closed
 * values: it throws on anything the vocabulary does not list, so a caller can
 * never widen it with something a request supplied. Four sites hand-rolled
 * `.map(quote).join(', ')` before this existed (#1887 D15).
 */
export function vocabularySqlList(name, values = vocabulary(name)) {
  const allowed = vocabulary(name);
  for (const value of values) {
    if (!allowed.includes(value)) {
      throw new Error(`"${value}" is not a "${name}" value (${allowed.join(', ')}) — a SQL list is built from the vocabulary, never from request data.`);
    }
  }
  return values.map(sqlStringLiteral).join(', ');
}

/** The assignment types as SQL text, for the statements that filter on them. */
export const assignmentTypeSqlList = (types) => vocabularySqlList('assignment-types', types);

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

// Why an access-review request went on from the reviewer the source asked to
// someone else (CertificationReviewers.redirectReason, migration 134): a
// delegation of one review, a standing forward of all the person's work, a
// reassignment by an administrator, or an escalation after no answer. Empty
// when the person asked still holds it. Add a value to the vocabulary file AND
// to the CHECK in migration 134 — the migration's test fails when they differ.
export const CERTIFICATION_REDIRECT_REASONS = vocabulary('certification-redirect-reasons');
// What came out of reviewing one item, in the same words for every source. A
// crawler maps its source's word to one of these and sends the source's own
// word as decisionDetail.
export const CERTIFICATION_DECISION_OUTCOMES = vocabulary('certification-decision-outcomes');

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
      isHidden: { type: 'boolean' },
      governanceResource: { type: 'boolean' },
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
      // The AssignmentPolicies row behind a governed assignment: a uuid column.
      policyId: { type: 'uuid' },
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
      policyId:            { type: 'uuid' },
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
      // The source's own, finer word for the state (migration 140).
      requestStateDetail: { type: 'string', maxLength: 50 },
      // The column's name before migration 140; stored as requestStateDetail.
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
      principalExternalId: { type: 'string', maxLength: 500 },
      principalDisplayName: { type: 'string', maxLength: 500 },
      // The campaign this decision was taken in (CertificationCampaigns).
      certificationCampaignId: { type: 'uuid' },
      certificationCampaignExternalId: { type: 'string', maxLength: 500 },
      decision: { type: 'string', enum: CERTIFICATION_DECISION_OUTCOMES },
      // The outcome in the source's own word (certify, revoke, NotNotified …).
      decisionDetail: { type: 'string', maxLength: 200 },
      justification: { type: 'string' },
      recommendation: { type: 'string', maxLength: 50 },
      reviewedByPrincipalId: { type: 'uuid' },
      // The column's name before migration 137; stored as reviewedByPrincipalId.
      reviewedBy: { type: 'uuid' },
      reviewedByExternalId: { type: 'string', maxLength: 500 },
      reviewedByDisplayName: { type: 'string', maxLength: 500 },
      reviewedDateTime: { type: 'string' },
      extendedAttributes: { type: 'json' },
    },
  },
  // One run of an access review in the source (migration 134). The field order
  // is the column order of "CertificationCampaigns"; the migration's test keeps
  // the two the same.
  'governance/certification-campaigns': {
    required: ['displayName'],
    idField: 'id',
    fields: {
      id: { type: 'uuid' },
      externalId: { type: 'string', maxLength: 500 },
      displayName: { type: 'string', maxLength: 500 },
      // What the campaign reviews, in the source's words (Manager, Application owner …).
      campaignType: { type: 'string', maxLength: 100 },
      campaignStatus: { type: 'string', maxLength: 50 },
      startDateTime: { type: 'string' },
      // The deadline.
      endDateTime: { type: 'string' },
      // The recurring set-up this run belongs to, as the source identifies it.
      seriesId: { type: 'string', maxLength: 500 },
      seriesDisplayName: { type: 'string', maxLength: 500 },
      extendedAttributes: { type: 'json' },
    },
  },
  // Who a campaign asked, and who the request went on to (migration 134).
  'governance/certification-reviewers': {
    required: [],
    requiredOneOf: [
      { fields: ['certificationCampaignId', 'certificationCampaignExternalId'] },
      { fields: ['principalId', 'principalExternalId'] },
    ],
    fields: {
      certificationCampaignId: { type: 'uuid' },
      certificationCampaignExternalId: { type: 'string', maxLength: 500 },
      principalId: { type: 'uuid' },
      principalExternalId: { type: 'string', maxLength: 500 },
      principalDisplayName: { type: 'string', maxLength: 500 },
      actingPrincipalId: { type: 'uuid' },
      actingPrincipalExternalId: { type: 'string', maxLength: 500 },
      actingPrincipalDisplayName: { type: 'string', maxLength: 500 },
      redirectReason: { type: 'string', enum: CERTIFICATION_REDIRECT_REASONS },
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
  'governance/certification-campaigns': 'CertificationCampaigns',
  'governance/certification-reviewers': 'CertificationReviewers',
  'principal-activity': 'PrincipalActivity',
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
  'governance/certification-campaigns': ['id'],
  'governance/certification-reviewers': ['certificationCampaignId', 'principalId'],
  // PrincipalActivity is keyed on (principalId, resourceId, activityType).
  // Aggregate rows use resourceId = AGG_RESOURCE_ID; the ingest engine
  // upserts via ON CONFLICT across the composite key, so the sentinel and
  // real-resource rows coexist cleanly under one unique constraint.
  'principal-activity': ['principalId', 'resourceId', 'activityType'],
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
  // One access-review campaign per full sync: the Entra crawler re-reads only the
  // rounds that can still change, so each upload may reconcile only its own campaign.
  'governance/certifications': ['certificationCampaignId'],
  // A campaign's reviewers are read per campaign, so each upload reconciles one.
  'governance/certification-reviewers': ['certificationCampaignId'],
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
