import { describe, it, expect } from 'vitest';
import { identityPhotoJoin, withPhotoDataUri } from './identityPhoto.js';

describe('identityPhotoJoin', () => {
  const sql = identityPhotoJoin('i');

  it('reads the photo of one of the person\'s live accounts that has one', () => {
    expect(sql).toContain('FROM "IdentityMembers" im JOIN "Principals" p ON p.id = im."principalId"');
    expect(sql).toContain('WHERE im."identityId" = i.id AND p.photo IS NOT NULL AND p."deletedAt" IS NULL');
    expect(sql).toMatch(/LIMIT 1\) ph ON true$/);
  });

  it('prefers the primary account, then a stable choice', () => {
    expect(sql).toContain('ORDER BY (p.id = i."primaryPrincipalId") DESC NULLS LAST, p.id');
  });

  it('refuses an alias that is not a plain name', () => {
    expect(() => identityPhotoJoin('i; DROP')).toThrow('Invalid alias');
    expect(() => identityPhotoJoin('I')).toThrow('Invalid alias');
  });
});

describe('withPhotoDataUri', () => {
  it('turns the bytes into a data URI and drops them from the row', () => {
    const row = { id: 'x', displayName: 'Dana', photo: Buffer.from([1, 2, 3]), photoContentType: 'image/png' };
    expect(withPhotoDataUri(row)).toEqual({ id: 'x', displayName: 'Dana', photoDataUri: 'data:image/png;base64,AQID' });
  });

  it('gives null when there is no photo, and passes no row through', () => {
    expect(withPhotoDataUri({ id: 'x', photo: null, photoContentType: null })).toEqual({ id: 'x', photoDataUri: null });
    expect(withPhotoDataUri(null)).toBeNull();
  });
});
