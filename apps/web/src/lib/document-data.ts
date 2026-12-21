import 'server-only';
import type { DocumentCategory, RecordPrivacy } from '@pokkisham/shared-types';
import { addDays, todayIn } from '@pokkisham/business-logic';
import { canEditDocumentUi, isDocumentSteward } from './document-access';
import { titleSearchPattern, type DocumentListFilters } from './document-query';
import { createSupabaseServerClient } from './supabase/server';

export interface DocumentPerson {
  id: string;
  displayName: string;
  ownerAccessPending: boolean;
  linkedUserId: string | null;
}

export interface DocumentListItem {
  id: string;
  title: string;
  category: DocumentCategory;
  privacy: RecordPrivacy;
  tags: string[];
  expiresOn: string | null;
  renewalOn: string | null;
  currentVersionId: string | null;
  managedByMemberId: string;
  createdAt: string;
  archivedAt: string | null;
}

export interface DocumentVersionItem {
  id: string;
  versionNumber: number;
  status: string;
  mimeType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  versionLabel: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface DocumentGrantItem {
  id: string;
  granteeMemberId: string;
  accessLevel: 'view' | 'edit';
  grantedByUserId: string | null;
}

export interface DocumentDetail extends DocumentListItem {
  familyId: string;
  description: string | null;
  ownerMemberIds: string[];
  versions: DocumentVersionItem[];
  grants: DocumentGrantItem[];
  steward: boolean;
  canEdit: boolean;
  canShare: boolean;
  canArchive: boolean;
}

const LIST_COLUMNS =
  'id, title, category, privacy, tags, expires_on, renewal_on, current_version_id, managed_by_member_id, created_at, archived_at';

function asListItem(row: {
  id: string;
  title: string;
  category: DocumentCategory;
  privacy: RecordPrivacy;
  tags: string[] | null;
  expires_on: string | null;
  renewal_on: string | null;
  current_version_id: string | null;
  managed_by_member_id: string;
  created_at: string;
  archived_at: string | null;
}): DocumentListItem {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    privacy: row.privacy,
    tags: row.tags ?? [],
    expiresOn: row.expires_on,
    renewalOn: row.renewal_on,
    currentVersionId: row.current_version_id,
    managedByMemberId: row.managed_by_member_id,
    createdAt: row.created_at,
    archivedAt: row.archived_at,
  };
}

export async function loadFamilyPeople(familyId: string): Promise<DocumentPerson[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('family_members')
    .select('id, display_name, owner_access_pending, linked_user_id')
    .eq('family_id', familyId)
    .order('display_name');
  if (error) throw new Error('Could not load family members');
  return (data ?? []).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    ownerAccessPending: row.owner_access_pending,
    linkedUserId: row.linked_user_id,
  }));
}

export async function loadActiveMemberIds(familyId: string): Promise<string[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('family_memberships')
    .select('member_id')
    .eq('family_id', familyId)
    .eq('status', 'active');
  if (error) throw new Error('Could not load family members');
  return (data ?? []).map((row) => row.member_id);
}

export async function loadVisibleDocuments(
  familyId: string,
  filters: DocumentListFilters,
): Promise<DocumentListItem[]> {
  const supabase = await createSupabaseServerClient();
  let ownerDocumentIds: string[] | null = null;
  if (filters.owner) {
    const { data: owners, error } = await supabase
      .from('document_owners')
      .select('document_id')
      .eq('family_id', familyId)
      .eq('member_id', filters.owner);
    if (error) throw new Error('Could not load documents');
    ownerDocumentIds = [...new Set((owners ?? []).map((row) => row.document_id))];
    if (ownerDocumentIds.length === 0) return [];
  }

  let query = supabase.from('documents').select(LIST_COLUMNS).eq('family_id', familyId);
  if (filters.archived) query = query.not('archived_at', 'is', null);
  else query = query.is('archived_at', null);
  if (filters.category) query = query.eq('category', filters.category as DocumentCategory);
  if (filters.privacy) query = query.eq('privacy', filters.privacy as RecordPrivacy);
  if (filters.manager) query = query.eq('managed_by_member_id', filters.manager);
  if (filters.missing) query = query.is('current_version_id', null);
  if (ownerDocumentIds) query = query.in('id', ownerDocumentIds);
  const pattern = titleSearchPattern(filters.q);
  if (pattern) query = query.ilike('title', pattern);

  if (filters.sort === 'title') query = query.order('title');
  else if (filters.sort === 'category') query = query.order('category').order('title');
  else if (filters.sort === 'expiry')
    query = query.order('expires_on', { ascending: true, nullsFirst: false });
  else query = query.order('created_at', { ascending: false });

  const { data, error } = await query;
  if (error) throw new Error('Could not load documents');
  return (data ?? []).map(asListItem);
}

export function summarizeDocuments(documents: DocumentListItem[]) {
  const today = todayIn();
  const soon = addDays(today, 30);
  const byCategory = new Map<string, number>();
  for (const doc of documents) {
    byCategory.set(doc.category, (byCategory.get(doc.category) ?? 0) + 1);
  }
  return {
    total: documents.length,
    missingFile: documents.filter((doc) => !doc.currentVersionId).length,
    byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    recent: [...documents].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5),
    expiring: documents
      .filter((doc) => doc.expiresOn && doc.expiresOn >= today && doc.expiresOn <= soon)
      .sort((a, b) => (a.expiresOn ?? '').localeCompare(b.expiresOn ?? '')),
    renewing: documents
      .filter((doc) => doc.renewalOn && doc.renewalOn >= today && doc.renewalOn <= soon)
      .sort((a, b) => (a.renewalOn ?? '').localeCompare(b.renewalOn ?? '')),
  };
}

export async function loadDocumentDetail(
  familyId: string,
  documentId: string,
  memberId: string,
  permissions: { edit: boolean; delete: boolean },
): Promise<DocumentDetail | null> {
  const supabase = await createSupabaseServerClient();
  const { data: document, error } = await supabase
    .from('documents')
    .select(`${LIST_COLUMNS}, family_id, description`)
    .eq('family_id', familyId)
    .eq('id', documentId)
    .maybeSingle();
  if (error) throw new Error('Could not load the document');
  if (!document) return null;

  const [owners, versions, grants, people] = await Promise.all([
    supabase.from('document_owners').select('member_id').eq('document_id', documentId),
    supabase
      .from('document_versions')
      .select(
        'id, version_number, status, mime_type, size_bytes, original_filename, version_label, effective_from, effective_to, created_at, completed_at',
      )
      .eq('document_id', documentId)
      .order('version_number', { ascending: false }),
    supabase
      .from('record_access_grants')
      .select('id, grantee_member_id, access_level, granted_by_user_id, revoked_at')
      .eq('record_type', 'document')
      .eq('record_id', documentId)
      .is('revoked_at', null),
    loadFamilyPeople(familyId),
  ]);
  if (owners.error || versions.error || grants.error)
    throw new Error('Could not load the document');

  const ownerMemberIds = (owners.data ?? []).map((row) => row.member_id);
  const me = people.find((person) => person.id === memberId);
  const steward = isDocumentSteward({
    memberId,
    managedByMemberId: document.managed_by_member_id,
    ownerMemberIds,
    ownerAccessPending: me?.ownerAccessPending ?? true,
  });
  const myGrant = (grants.data ?? []).find((grant) => grant.grantee_member_id === memberId);

  return {
    ...asListItem(document),
    familyId: document.family_id,
    description: document.description,
    ownerMemberIds,
    versions: (versions.data ?? []).map((row) => ({
      id: row.id,
      versionNumber: row.version_number,
      status: row.status,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      originalFilename: row.original_filename,
      versionLabel: row.version_label,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      createdAt: row.created_at,
      completedAt: row.completed_at,
    })),
    grants: steward
      ? (grants.data ?? []).map((row) => ({
          id: row.id,
          granteeMemberId: row.grantee_member_id,
          accessLevel: row.access_level,
          grantedByUserId: row.granted_by_user_id,
        }))
      : [],
    steward,
    canEdit: canEditDocumentUi({
      archived: document.archived_at !== null,
      hasEditPermission: permissions.edit,
      steward,
      privacy: document.privacy,
      hasEditGrant: myGrant?.access_level === 'edit',
    }),
    canShare: steward && document.archived_at === null,
    canArchive: steward && permissions.delete && document.archived_at === null,
  };
}
