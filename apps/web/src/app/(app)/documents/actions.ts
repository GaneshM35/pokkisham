'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  createDocumentSchema,
  documentGrantSchema,
  documentIdSchema,
  documentManagerSchema,
  documentOwnersSchema,
  documentPrivacySchema,
  grantIdSchema,
  parseDocumentTags,
  updateDocumentMetadataSchema,
  updateDocumentSchema,
  versionIdSchema,
} from '@pokkisham/validation';
import {
  databaseErrorState,
  fieldErrorState,
  formValues,
  type ActionState,
} from '@/lib/action-state';
import { createSupabaseServerClient } from '@/lib/supabase/server';

function ownerIds(formData: FormData): string[] {
  return formData
    .getAll('ownerMemberIds')
    .filter((value): value is string => typeof value === 'string');
}

function tagsFrom(formData: FormData): string[] {
  return parseDocumentTags(String(formData.get('tags') ?? ''));
}

function revalidateDocument(documentId: string) {
  revalidatePath('/documents');
  revalidatePath(`/documents/${documentId}`);
  revalidatePath(`/documents/${documentId}/edit`);
}

export async function createDocument(
  _prev: ActionState<{ documentId: string }>,
  formData: FormData,
): Promise<ActionState<{ documentId: string }>> {
  const parsed = createDocumentSchema.safeParse({
    ...formValues(formData),
    ownerMemberIds: ownerIds(formData),
    tags: tagsFrom(formData),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { data: documentId, error } = await supabase.rpc('create_document', {
    p_family_id: parsed.data.familyId,
    p_title: parsed.data.title,
    p_category: parsed.data.category,
    p_privacy: parsed.data.privacy,
    p_owner_member_ids: parsed.data.ownerMemberIds,
  });
  if (error || !documentId) return databaseErrorState(error);

  const metadata = await supabase.rpc('set_document_metadata', {
    p_document_id: documentId,
    p_description: parsed.data.description,
    p_tags: parsed.data.tags,
    p_expires_on: parsed.data.expiresOn,
    p_renewal_on: parsed.data.renewalOn,
  });
  if (metadata.error) return databaseErrorState(metadata.error);

  revalidatePath('/documents');
  return { status: 'success', data: { documentId } };
}

export async function updateDocument(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = updateDocumentSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('update_document', {
    p_document_id: parsed.data.documentId,
    p_title: parsed.data.title,
    p_category: parsed.data.category,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Document details saved.' };
}

export async function updateDocumentMetadata(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = updateDocumentMetadataSchema.safeParse({
    ...formValues(formData),
    tags: tagsFrom(formData),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_document_metadata', {
    p_document_id: parsed.data.documentId,
    p_description: parsed.data.description,
    p_tags: parsed.data.tags,
    p_expires_on: parsed.data.expiresOn,
    p_renewal_on: parsed.data.renewalOn,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Metadata saved.' };
}

export async function setDocumentPrivacy(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = documentPrivacySchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_document_privacy', {
    p_document_id: parsed.data.documentId,
    p_privacy: parsed.data.privacy,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Privacy updated.' };
}

export async function setDocumentOwners(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = documentOwnersSchema.safeParse({
    documentId: formData.get('documentId'),
    ownerMemberIds: ownerIds(formData),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_document_owners', {
    p_document_id: parsed.data.documentId,
    p_owner_member_ids: parsed.data.ownerMemberIds,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Owners updated.' };
}

export async function setDocumentManager(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = documentManagerSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_document_manager', {
    p_document_id: parsed.data.documentId,
    p_member_id: parsed.data.memberId,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Manager updated.' };
}

export async function grantDocumentAccess(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = documentGrantSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('grant_record_access', {
    p_record_type: 'document',
    p_record_id: parsed.data.documentId,
    p_grantee_member_id: parsed.data.granteeMemberId,
    p_access_level: parsed.data.accessLevel,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Access granted.' };
}

export async function revokeDocumentAccess(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = grantIdSchema.safeParse(formValues(formData));
  const documentId = String(formData.get('documentId') ?? '');
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revoke_record_access', {
    p_grant_id: parsed.data.grantId,
  });
  if (error) return databaseErrorState(error);
  if (documentId) revalidateDocument(documentId);
  return { status: 'success', message: 'Access revoked.' };
}

export async function archiveDocument(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = documentIdSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('archive_document', {
    p_document_id: parsed.data.documentId,
  });
  if (error) return databaseErrorState(error);
  revalidatePath('/documents');
  redirect('/documents');
}

export async function setCurrentDocumentVersion(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = versionIdSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_current_document_version', {
    p_document_id: parsed.data.documentId,
    p_version_id: parsed.data.versionId,
  });
  if (error) return databaseErrorState(error);
  revalidateDocument(parsed.data.documentId);
  return { status: 'success', message: 'Current version updated.' };
}
