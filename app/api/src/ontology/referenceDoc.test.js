import { describe, it, expect } from 'vitest';
import { renderReference } from './referenceDoc.js';
import { coreClassDiagram } from './mermaid.js';
import { CONTEXT_TTL, MINI_TTL, modelOf } from './__tests__/miniOntology.js';

describe('renderReference', () => {
  const md = renderReference(modelOf());
  const lines = md.split('\n');

  it('starts with the title and the generated-page notice, ends with one newline', () => {
    expect(lines[0]).toBe('# Core Model Reference');
    expect(lines[2]).toBe('!!! info "Generated page"');
    expect(md.endsWith('|\n')).toBe(true);
  });

  it('embeds the class diagram inside a generated region', () => {
    const begin = lines.indexOf('<!-- BEGIN GENERATED: ontology core-classes -->');
    const end = lines.indexOf('<!-- END GENERATED: ontology core-classes -->');
    expect(begin).toBeGreaterThan(0);
    expect(lines.slice(begin + 1, end).join('\n')).toBe(['```mermaid', coreClassDiagram(modelOf()), '```'].join('\n'));
  });

  it('puts node tables before edge tables, each sorted by table name', () => {
    const headings = lines.filter(l => /^##+ /.test(l));
    expect(headings).toEqual([
      '## Type hierarchy and relationship types',
      '## Node tables', '### Principals', '### Resources', '### Systems',
      '## Edge tables', '### ResourceAssignments', '### ResourceRelationships',
      '## Value lists', '### Assignment type',
    ]);
  });

  it('gives the knowledge tables their own section after the edge tables, and none when there are none', () => {
    const out = renderReference(modelOf(`${MINI_TTL}\nia:Knowledge a owl:Class ; rdfs:label "Knowledge" ; rdfs:comment "Statements." .
ia:Claim a owl:Class ; rdfs:subClassOf ia:Knowledge ; rdfs:label "Claim" ; rdfs:comment "A statement." ; ia:table "Claims" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" .`)).split('\n');
    const heads = out.filter(l => /^##+ /.test(l));
    expect(heads.slice(heads.indexOf('## Edge tables'))).toEqual(['## Edge tables', '### ResourceAssignments', '### ResourceRelationships', '## Knowledge tables', '### Claims', '## Value lists', '### Assignment type']);
    expect(out).toContain('`ia:Claim` · Knowledge table · A statement.');
    expect(lines).not.toContain('## Knowledge tables');
  });

  it('gives the activity tables their own section, after knowledge and before the value lists, and none when there are none', () => {
    const out = renderReference(modelOf(`${MINI_TTL}\nia:Knowledge a owl:Class ; rdfs:label "Knowledge" ; rdfs:comment "Statements." .
ia:Claim a owl:Class ; rdfs:subClassOf ia:Knowledge ; rdfs:label "Claim" ; rdfs:comment "A statement." ; ia:table "Claims" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" .
ia:Activity a owl:Class ; rdfs:label "Activity" ; rdfs:comment "Seen." .
ia:ActivityObservation a owl:Class ; rdfs:subClassOf ia:Activity ; rdfs:label "Activity observation" ; rdfs:comment "What a source saw." ; ia:table "ActivityObservations" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" .`)).split('\n');
    const heads = out.filter(l => /^##+ /.test(l));
    expect(heads.slice(heads.indexOf('## Knowledge tables'))).toEqual(['## Knowledge tables', '### Claims', '## Activity tables', '### ActivityObservations', '## Value lists', '### Assignment type']);
    expect(out).toContain('`ia:ActivityObservation` · Activity table · What a source saw.');
    // Not a node table: it must not be listed among them.
    expect(heads.slice(0, heads.indexOf('## Edge tables'))).not.toContain('### ActivityObservations');
    expect(lines).not.toContain('## Activity tables');
  });

  it('lists a closed discriminator as exact values and an open one as an open vocabulary', () => {
    expect(md).toContain('`principalType` accepts exactly these values:');
    expect(md).toContain('`resourceType` is an open vocabulary — any value is accepted.');
    // A type names its template, not its parent class.
    expect(md).toContain('| `GroupOwnership` | `ia:GroupOwnership` | Permission | Owners of a group. |');
  });

  it('renders a column row with its references, values and ingest aliases', () => {
    expect(md).toContain('| `principalId` | `ia:principalId` | uuid | → Principals | Holder. Ingest alias: `principalExternalId`. |');
    expect(md).toContain('| `assignmentType` | `ia:assignmentType` | text | `Direct`, `Eligible` | How. |');
    expect(md).toContain('| `resourceType` | `ia:resourceType` | text | open vocabulary | Kind. |');
  });

  it('lists the relationship types of an edge table with their endpoints', () => {
    expect(md).toContain('| `HasOwnership` | `ia:hasOwnership` | ia:Resource → ia:GroupOwnership | Owned to ownership. |');
  });

  it('marks retired and unused columns', () => {
    const ttl = `${MINI_TTL}\nia:displayName <http://www.w3.org/2002/07/owl#deprecated> true ; ia:status "unused" .`;
    expect(renderReference(modelOf(ttl))).toContain('| **Retired.** **Unused.** Name. |');
  });

  it('escapes a pipe inside a description so the table survives', () => {
    const ttl = MINI_TTL.replace('rdfs:comment "Kind." ; rdfs:isDefinedBy <https://identityatlas.io/ontology> .\nia:resourceType', 'rdfs:comment "A | B." ; rdfs:isDefinedBy <https://identityatlas.io/ontology> .\nia:resourceType');
    expect(renderReference(modelOf(ttl))).toContain('A \\| B.');
  });

  it('escapes a backslash before the pipe, so a description cannot smuggle in its own escape', () => {
    const ttl = MINI_TTL.replace('rdfs:comment "Kind." ; rdfs:isDefinedBy <https://identityatlas.io/ontology> .\nia:resourceType', 'rdfs:comment "C:\\\\x \\\\| y." ; rdfs:isDefinedBy <https://identityatlas.io/ontology> .\nia:resourceType');
    // Turtle "C:\\x \\| y." is the text C:\x \| y. → cell C:\\x \\\| y.
    expect(renderReference(modelOf(ttl))).toContain('| C:\\\\x \\\\\\| y. |');
  });

  it('says which columns use each value list', () => {
    expect(md).toContain('`ia:AssignmentType` — How it is held. Used by `ResourceAssignments.assignmentType`.');
  });
});

describe('renderReference — context types', () => {
  const md = renderReference(modelOf(CONTEXT_TTL));

  it('adds what a context type groups and what makes it', () => {
    expect(md).toContain('| Value | Class | Template | Groups | Made by | Meaning |');
    expect(md).toContain('| `ManagerHierarchy` | `ia:ManagerHierarchyContext` | Organizational unit | Principal | plugin `manager-hierarchy` | A team. |');
    // Target types sorted, and a type no plugin emits is made by application code.
    expect(md).toContain('| `Tag` | `ia:TagContext` | Tag | Principal, Resource | application code | A label. |');
  });

  it('keeps the four-column table for type lists without context annotations', () => {
    expect(md).toContain('| `GroupOwnership` | `ia:GroupOwnership` | Permission | Owners of a group. |');
  });
});
