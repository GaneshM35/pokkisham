import { describe, expect, it } from 'vitest';
import { parseDocumentListFilters, titleSearchPattern } from './document-query';

describe('document list filters', () => {
  it('ignores unknown categories and unsafe owner ids', () => {
    expect(
      parseDocumentListFilters({
        q: 'passport',
        category: 'secrets',
        owner: 'not-a-uuid',
        sort: 'DROP TABLE',
      }),
    ).toMatchObject({ q: 'passport', category: '', owner: '', sort: 'newest' });
  });

  it('escapes title search wildcards so filters cannot enumerate extra rows', () => {
    expect(titleSearchPattern('100%_done')).toBe('%100\\%\\_done%');
    expect(titleSearchPattern('  ')).toBeNull();
  });
});
