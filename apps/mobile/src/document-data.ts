import type { DocumentCategory, RecordPrivacy } from '@pokkisham/shared-types';
import { PERMISSIONS, type Permission } from '@pokkisham/shared-types';
import { titleSearchPattern, type DocumentListFilters } from '@pokkisham/validation';
import { canEditDocumentUi, isDocumentSteward } from './document-access';
import { supabase } from './supabase';

export interface DocumentPerson {
  id: string;
  displayName: string;
  ownerAccessPending: boolean;
  linkedUserId: string | null;
}

export interface DocumentMembership {
  memberId: string;
  userId: string;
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
  createdAt: string;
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

export interface VaultContext {
  memberId: string;
  permissions: Permission[];
  people: DocumentPerson[];
  memberships: DocumentMembership[];
}

const LIST_COLUMNS =
  'id, title, category, privacy, tags, expires_on, renewal_on, current_version_id, managed_by_member_id, created_at, archived_at';

function client() {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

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
  const db = client();
  const { data, error } = await db
    .from('family_members')
    .select('id, display_name, owner_access_pending, linked_user_id')
    .eq('family_id', familyId)
    .order('display_name');
  if (error) throw new Error('Could not load family people');
  return (data ?? []).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    ownerAccessPending: row.owner_access_pending,
    linkedUserId: row.linked_user_id,
  }));
}

export async function loadVaultContext(familyId: string, userId: string): Promise<VaultContext> {
  const db = client();
  const [people, membership, activeMemberships, permissions] = await Promise.all([
    db
      .from('family_members')
      .select('id, display_name, owner_access_pending, linked_user_id')
      .eq('family_id', familyId)
      .order('display_name'),
    db
      .from('family_memberships')
      .select('member_id')
      .eq('family_id', familyId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle(),
    db
      .from('family_memberships')
      .select('member_id, user_id')
      .eq('family_id', familyId)
      .eq('status', 'active'),
    db.rpc('get_my_permissions', { p_family_id: familyId }),
  ]);
  if (
    people.error ||
    membership.error ||
    activeMemberships.error ||
    permissions.error ||
    !membership.data
  ) {
    throw new Error('Could not load the vault');
  }
  return {
    memberId: membership.data.member_id,
    permissions: (permissions.data ?? []).filter((p): p is Permission =>
      (PERMISSIONS as readonly string[]).includes(p),
    ),
    people: (people.data ?? []).map((row) => ({
      id: row.id,
      displayName: row.display_name,
      ownerAccessPending: row.owner_access_pending,
      linkedUserId: row.linked_user_id,
    })),
    memberships: (activeMemberships.data ?? []).map((row) => ({
      memberId: row.member_id,
      userId: row.user_id,
    })),
  };
}

export async function loadVisibleDocuments(
  familyId: string,
  filters: DocumentListFilters,
): Promise<DocumentListItem[]> {
  const db = client();
  let query = db.from('documents').select(LIST_COLUMNS).eq('family_id', familyId);
  if (filters.archived) query = query.not('archived_at', 'is', null);
  else query = query.is('archived_at', null);
  if (filters.category) query = query.eq('category', filters.category as DocumentCategory);
  if (filters.privacy) query = query.eq('privacy', filters.privacy as RecordPrivacy);
  if (filters.manager) query = query.eq('managed_by_member_id', filters.manager);
  if (filters.missing) query = query.is('current_version_id', null);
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

export async function loadDocumentDetail(
  familyId: string,
  documentId: string,
  memberId: string,
  permissions: { edit: boolean; delete: boolean },
): Promise<DocumentDetail | null> {
  const db = client();
  const { data: document, error } = await db
    .from('documents')
    .select(`${LIST_COLUMNS}, family_id, description`)
    .eq('family_id', familyId)
    .eq('id', documentId)
    .maybeSingle();
  if (error) throw new Error('Could not load the document');
  if (!document) return null;

  const [owners, versions, grants, people] = await Promise.all([
    db
      .from('document_owners')
      .select('member_id')
      .eq('document_id', documentId)
      .is('ended_at', null),
    db
      .from('document_versions')
      .select(
        'id, version_number, status, mime_type, size_bytes, original_filename, version_label, effective_from, effective_to, created_at, completed_at',
      )
      .eq('document_id', documentId)
      .order('version_number', { ascending: false }),
    db
      .from('record_access_grants')
      .select('id, grantee_member_id, access_level, granted_by_user_id, created_at')
      .eq('record_type', 'document')
      .eq('record_id', documentId)
      .is('revoked_at', null),
    db
      .from('family_members')
      .select('id, display_name, owner_access_pending')
      .eq('family_id', familyId),
  ]);
  if (owners.error || versions.error || grants.error || people.error) {
    throw new Error('Could not load the document');
  }

  const ownerMemberIds = (owners.data ?? []).map((row) => row.member_id);
  const me = (people.data ?? []).find((person) => person.id === memberId);
  const steward = isDocumentSteward({
    memberId,
    managedByMemberId: document.managed_by_member_id,
    ownerMemberIds,
    ownerAccessPending: me?.owner_access_pending ?? true,
  });
  const myGrant = (grants.data ?? []).find((grant) => grant.grantee_member_id === memberId);
  const archived = document.archived_at !== null;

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
          createdAt: row.created_at,
        }))
      : [],
    steward,
    canEdit: canEditDocumentUi({
      archived,
      hasEditPermission: permissions.edit,
      steward,
      privacy: document.privacy,
      hasEditGrant: myGrant?.access_level === 'edit',
    }),
    canShare: steward && !archived,
    canArchive: steward && permissions.delete && !archived,
  };
}

export async function readVersionMeta(versionId: string) {
  const { data } = await client()
    .from('document_versions')
    .select('mime_type, original_filename, status')
    .eq('id', versionId)
    .maybeSingle();
  if (!data) return null;
  return {
    mimeType: data.mime_type,
    originalFilename: data.original_filename,
    status: data.status,
  };
}

export const EMPTY_DOCUMENT_FILTERS: DocumentListFilters = {
  q: '',
  category: '',
  privacy: '',
  owner: '',
  manager: '',
  archived: false,
  missing: false,
  sort: 'newest',
};
