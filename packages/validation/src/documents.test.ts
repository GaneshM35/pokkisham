import { describe, expect, it } from 'vitest';
import { createDocumentSchema, parseDocumentTags, updateDocumentMetadataSchema } from './documents';

const FAMILY = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const DOC = '33333333-3333-4333-8333-333333333333';

describe('document form validation', () => {
  it('accepts a complete create payload and parses tags', () => {
    const parsed = createDocumentSchema.parse({
      familyId: FAMILY,
      title: 'Passport',
      category: 'identity',
      privacy: 'private',
      ownerMemberIds: [OWNER],
      description: '  Travel document  ',
      tags: parseDocumentTags('identity, travel'),
      expiresOn: '2030-01-01',
      renewalOn: '2029-10-01',
    });
    expect(parsed.description).toBe('Travel document');
    expect(parsed.tags).toEqual(['identity', 'travel']);
  });

  it('rejects renewal after expiry, oversized descriptions and duplicate tags', () => {
    expect(
      updateDocumentMetadataSchema.safeParse({
        documentId: DOC,
        description: '',
        tags: [],
        expiresOn: '2027-01-01',
        renewalOn: '2027-01-02',
      }).success,
    ).toBe(false);
    expect(
      updateDocumentMetadataSchema.safeParse({
        documentId: DOC,
        description: 'x'.repeat(2001),
        tags: [],
        expiresOn: '',
        renewalOn: '',
      }).success,
    ).toBe(false);
    expect(
      updateDocumentMetadataSchema.safeParse({
        documentId: DOC,
        description: '',
        tags: ['Tax', 'tax'],
        expiresOn: '',
        renewalOn: '',
      }).success,
    ).toBe(false);
  });
});
