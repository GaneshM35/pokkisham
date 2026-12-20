import { DOCUMENT_CATEGORIES } from '@pokkisham/validation';
import { PRIVACY_LEVELS } from '@pokkisham/shared-types';

export const DOCUMENT_SORTS = ['newest', 'title', 'category', 'expiry'] as const;
export type DocumentSort = (typeof DOCUMENT_SORTS)[number];

export interface DocumentListFilters {
  q: string;
  category: string;
  privacy: string;
  owner: string;
  manager: string;
  archived: boolean;
  missing: boolean;
  sort: DocumentSort;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseDocumentListFilters(
  params: Record<string, string | string[] | undefined>,
): DocumentListFilters {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const category = one('category');
  const privacy = one('privacy');
  const sort = one('sort');
  return {
    q: one('q').slice(0, 120),
    category: (DOCUMENT_CATEGORIES as readonly string[]).includes(category) ? category : '',
    privacy: (PRIVACY_LEVELS as readonly string[]).includes(privacy) ? privacy : '',
    owner: UUID.test(one('owner')) ? one('owner') : '',
    manager: UUID.test(one('manager')) ? one('manager') : '',
    archived: one('archived') === '1',
    missing: one('missing') === '1',
    sort: (DOCUMENT_SORTS as readonly string[]).includes(sort) ? (sort as DocumentSort) : 'newest',
  };
}

/** Escape PostgREST `ilike` wildcards so a search cannot broaden the match. */
export function titleSearchPattern(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  return `%${trimmed.replace(/[%_\\]/g, '\\$&')}%`;
}
