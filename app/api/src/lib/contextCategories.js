// The template a known contextType falls under — DERIVED from the one
// classification registry (tools/crawlers/shared/classifications/context-types.json,
// read by ingest/contextClassification.js), which is also what the migration (094)
// backfilled with, what the ingest derives a missing contextCategory from, and
// what the ontology describes (ontology/core.ttl: each type's template ancestor).
// A value the registry does not place gets no template: it stays readable and
// shows under "Other" until a source, a plugin or an analyst places it.
//
// Plugins do not use this: they declare their template themselves
// (contexts/plugins/*.js contextCategory) and the ontology check holds the two
// in step. The crawler-synced values (OrgUnit, Department, Location …) are why
// the registry lists them.

import { CONTEXT_CATEGORIES } from '../ingest/validation.js';
import { classifiedContextTypes } from '../ingest/contextClassification.js';

export const CONTEXT_TYPE_CATEGORY = Object.freeze(classifiedContextTypes());

/**
 * The template for a contextType, or null when the value is not a known one.
 *
 * The second check is not redundant with the registry's own ⊆ guard
 * (ingest/contextClassification.guard.test.js): it re-validates at RUN time, so
 * drift between the registry and the closed "context-categories" vocabulary can
 * never change what the ingest stores (ingest/normalization.js) — it derives
 * nothing rather than a value the column's CHECK would reject.
 */
export function categoryForContextType(contextType) {
  const category = Object.hasOwn(CONTEXT_TYPE_CATEGORY, contextType) ? CONTEXT_TYPE_CATEGORY[contextType] : null;
  return CONTEXT_CATEGORIES.includes(category) ? category : null;
}

// The templates whose contexts have people who answer for them (ContextRoles,
// migration 095): an organizational unit, a logical application and a catalog
// of business roles (its owners). A Segment or a Tag carries no roles. Shared by the roles API and the ingest, which
// states a synced owner as the Accountable (ingest/contextOwners.js).
export const ROLE_BEARING_CATEGORIES = new Set(['OrganizationalUnit', 'LogicalApplication', 'Catalog']);

// The templates with a full page of their own: the people overview, interviews
// and an Accountable suggestion. A catalog has roles but none of these.
export const PROFILED_CATEGORIES = new Set(['OrganizationalUnit', 'LogicalApplication']);
