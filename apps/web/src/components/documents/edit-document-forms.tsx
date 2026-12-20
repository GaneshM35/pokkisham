'use client';

import { useActionState } from 'react';
import { DOCUMENT_CATEGORIES } from '@pokkisham/validation';
import { updateDocument, updateDocumentMetadata } from '@/app/(app)/documents/actions';
import { FormMessage, SubmitButton, fieldError } from '@/components/forms/form-controls';
import { SelectField, TextField } from '@/components/ui/field';
import { DOCUMENT_CATEGORY_LABELS } from '@/lib/document-labels';
import { IDLE } from '@/lib/action-state';

export function EditTitleForm({
  documentId,
  title,
  category,
}: {
  documentId: string;
  title: string;
  category: string;
}) {
  const [state, action] = useActionState(updateDocument, IDLE);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="documentId" value={documentId} />
      <FormMessage state={state} />
      <TextField
        label="Title"
        name="title"
        defaultValue={title}
        required
        error={fieldError(state, 'title')}
      />
      <SelectField label="Category" name="category" defaultValue={category}>
        {DOCUMENT_CATEGORIES.map((value) => (
          <option key={value} value={value}>
            {DOCUMENT_CATEGORY_LABELS[value]}
          </option>
        ))}
      </SelectField>
      <SubmitButton pendingLabel="Saving…">Save title and category</SubmitButton>
    </form>
  );
}

export function EditMetadataForm({
  documentId,
  description,
  tags,
  expiresOn,
  renewalOn,
}: {
  documentId: string;
  description: string | null;
  tags: string[];
  expiresOn: string | null;
  renewalOn: string | null;
}) {
  const [state, action] = useActionState(updateDocumentMetadata, IDLE);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="documentId" value={documentId} />
      <FormMessage state={state} />
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Description</span>
        <textarea
          name="description"
          rows={4}
          maxLength={2000}
          defaultValue={description ?? ''}
          className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
        />
      </label>
      <TextField label="Tags" name="tags" defaultValue={tags.join(', ')} hint="Comma-separated." />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Expiry date"
          name="expiresOn"
          type="date"
          defaultValue={expiresOn ?? ''}
        />
        <TextField
          label="Renewal date"
          name="renewalOn"
          type="date"
          defaultValue={renewalOn ?? ''}
        />
      </div>
      <SubmitButton pendingLabel="Saving…">Save metadata</SubmitButton>
    </form>
  );
}
