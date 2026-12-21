import { describe, expect, it } from 'vitest';
import {
  clearVaultCache,
  isReadablePickerUri,
  pickerExpiredMessage,
  rememberVaultCacheUri,
  vaultCacheName,
  vaultCacheUris,
} from './document-cache';
import type { DocumentListItem } from './document-data';
import { summarizeDocuments } from './document-summary';
import {
  clearVaultSecrets,
  hasVaultSecrets,
  rememberSignedUrl,
  rememberUploadGrant,
} from './document-secrets';
import { allowedSupabaseUrl, parseStartGrant, signedUploadUrl } from './document-net';

const DOC: DocumentListItem = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Passport',
  category: 'identity',
  privacy: 'private',
  tags: [],
  expiresOn: null,
  renewalOn: null,
  currentVersionId: '22222222-2222-4222-8222-222222222222',
  managedByMemberId: '33333333-3333-4333-8333-333333333333',
  createdAt: '2026-12-01T00:00:00Z',
  archivedAt: null,
};

describe('temporary credential and cache cleanup', () => {
  it('clears upload tokens and signed URLs from memory', () => {
    rememberUploadGrant('fam/doc/ver', 'secret-token');
    rememberSignedUrl('https://proj.supabase.co/storage/v1/object/sign/documents/x?token=abc');
    expect(hasVaultSecrets()).toBe(true);
    clearVaultSecrets();
    expect(hasVaultSecrets()).toBe(false);
  });

  it('forgets cached vault files after cleanup', async () => {
    rememberVaultCacheUri('file:///cache/pokkisham-vault/a.pdf');
    const removed: string[] = [];
    await clearVaultCache(async (uri) => {
      removed.push(uri);
    });
    expect(removed).toEqual(['file:///cache/pokkisham-vault/a.pdf']);
    expect(vaultCacheUris()).toEqual([]);
  });
});

describe('Android and iOS file handling', () => {
  it('accepts iOS file URLs and Android content URIs before copying', () => {
    expect(isReadablePickerUri('file:///var/mobile/Containers/Data/tmp/doc.pdf')).toBe(true);
    expect(isReadablePickerUri('content://com.android.providers.media.documents/document/1')).toBe(
      true,
    );
    expect(isReadablePickerUri('ph://asset-id')).toBe(true);
    expect(isReadablePickerUri('https://example.com/file.pdf')).toBe(false);
  });

  it('names cache files by version id rather than original titles', () => {
    expect(vaultCacheName('33333333-3333-4333-8333-333333333333', 'image/heic')).toBe(
      '33333333-3333-4333-8333-333333333333.heic',
    );
    expect(pickerExpiredMessage()).toMatch(/no longer available/);
  });
});

describe('upload grant and host checks', () => {
  it('accepts only the reserved family/document/version path', () => {
    const documentId = '44444444-4444-4444-8444-444444444444';
    const versionId = '33333333-3333-4333-8333-333333333333';
    const familyId = '55555555-5555-4555-8555-555555555555';
    expect(
      parseStartGrant(
        {
          versionId,
          versionNumber: 1,
          bucket: 'documents',
          path: `${familyId}/${documentId}/${versionId}`,
          token: 'tok',
        },
        documentId,
      ),
    ).toMatchObject({ versionId, versionNumber: 1 });
    expect(
      parseStartGrant(
        {
          versionId,
          versionNumber: 1,
          bucket: 'documents',
          path: `${familyId}/other/${versionId}`,
          token: 'tok',
        },
        documentId,
      ),
    ).toBeNull();
  });

  it('builds upload URLs only for the configured host', () => {
    expect(allowedSupabaseUrl('https://evil.example/x', 'https://proj.supabase.co')).toBe(false);
    expect(
      signedUploadUrl('https://proj.supabase.co', 'a/b/c', 'tok')?.startsWith(
        'https://proj.supabase.co/storage/v1/object/upload/sign/documents/',
      ),
    ).toBe(true);
  });
});

describe('dashboard summary', () => {
  it('counts only the already-authorized rows it is given', () => {
    const summary = summarizeDocuments([DOC]);
    expect(summary.total).toBe(1);
    expect(summary.byCategory).toEqual([['identity', 1]]);
    expect(summary.recent).toHaveLength(1);
  });
});
