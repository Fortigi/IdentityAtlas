import { describe, it, expect } from 'vitest';
import { GROUP_RESOURCE_TYPES } from './groupResourceTypes.js';
import { GROUP_RESOURCE_TYPES as ENGINE_GROUP_TYPES } from '../effectiveAccess/engine.js';

describe('GROUP_RESOURCE_TYPES', () => {
  it('names every resource type whose members inherit its access: directory groups and SharePoint groups', () => {
    expect(GROUP_RESOURCE_TYPES).toEqual(['Group', 'SharePointGroup']);
  });

  it('is the very list the effective-access engine expands through', () => {
    expect(ENGINE_GROUP_TYPES).toBe(GROUP_RESOURCE_TYPES);
  });
});
