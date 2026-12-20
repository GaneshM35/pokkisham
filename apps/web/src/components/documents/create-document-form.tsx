'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState } from 'react';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { DOCUMENT_CATEGORIES } from '@pokkisham/validation';
import { createDocument } from '@/app/(app)/documents/actions';
import { FormMessage, fieldError } from '@/components/forms/form-controls';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { DOCUMENT_ACCEPT } from '@/lib/document-bytes';
import { DOCUMENT_CATEGORY_LABELS } from '@/lib/document-labels';
import type { DocumentPerson } from '@/lib/document-data';
import { IDLE, type ActionState } from '@/lib/action-state';

export function CreateDocumentForm({
  familyId,
  currentMemberId,
  people,
}: {
  familyId: string;
  currentMemberId: string;
  people: DocumentPerson[];
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pendingUpload, setPendingUpload] = useState(false);
  const [state, action] = useActionState(
    async (prev: ActionState<{ documentId: string }>, formData: FormData) => {
      const result = await createDocument(prev, formData);
      if (result.status !== 'success' || !result.data?.documentId) return result;
      const documentId = result.data.documentId;
      if (file) {
        setPendingUpload(true);
        const body = new FormData();
        body.set('documentId', documentId);
        body.set('file', file);
        const uploaded = await fetch('/api/documents/upload', { method: 'POST', body });
        setPendingUpload(false);
        if (!uploaded.ok) {
          const payload = (await uploaded.json().catch(() => null)) as { error?: string } | null;
          setUploadError(
            payload?.error ?? 'The document was created, but the file was not stored.',
          );
          router.push(`/documents/${documentId}`);
          return result;
        }
      }
      router.push(`/documents/${documentId}`);
      return result;
    },
    IDLE,
  );

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <FormMessage state={state} />
      {uploadError && (
        <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-negative">
          {uploadError}
        </p>
      )}
      <TextField label="Title" name="title" required error={fieldError(state, 'title')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Category"
          name="category"
          required
          error={fieldError(state, 'category')}
        >
          {DOCUMENT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {DOCUMENT_CATEGORY_LABELS[category]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Privacy" name="privacy" defaultValue="private">
          {PRIVACY_LEVELS.map((privacy) => (
            <option key={privacy} value={privacy}>
              {PRIVACY_LEVEL_LABELS[privacy]}
            </option>
          ))}
        </SelectField>
      </div>
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Description</span>
        <textarea
          name="description"
          rows={3}
          maxLength={2000}
          className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
        />
      </label>
      <TextField
        label="Tags"
        name="tags"
        hint="Comma-separated, up to 12 tags."
        error={fieldError(state, 'tags')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Expiry date"
          name="expiresOn"
          type="date"
          error={fieldError(state, 'expiresOn')}
        />
        <TextField
          label="Renewal date"
          name="renewalOn"
          type="date"
          error={fieldError(state, 'renewalOn')}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Legal owners</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {people.map((person) => (
            <label key={person.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="ownerMemberIds"
                value={person.id}
                defaultChecked={person.id === currentMemberId}
              />
              {person.displayName}
            </label>
          ))}
        </div>
        {fieldError(state, 'ownerMemberIds') && (
          <p className="text-xs text-negative">{fieldError(state, 'ownerMemberIds')}</p>
        )}
      </fieldset>
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">First file (optional)</span>
        <input
          type="file"
          accept={DOCUMENT_ACCEPT}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="block w-full text-sm"
        />
        <span className="text-xs text-text-muted">PDF, JPEG, PNG or HEIC. Up to 20 MB.</span>
      </label>
      <Button type="submit" disabled={pendingUpload || state.status === 'success'}>
        {pendingUpload ? 'Uploading…' : 'Save document'}
      </Button>
    </form>
  );
}
