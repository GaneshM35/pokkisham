'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DOCUMENT_ACCEPT } from '@/lib/document-bytes';

export function VersionUpload({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const file = data.get('file');
        if (!(file instanceof File) || file.size === 0) {
          setError('Choose a file to upload');
          return;
        }
        setPending(true);
        setError(null);
        data.set('documentId', documentId);
        const response = await fetch('/api/documents/upload', { method: 'POST', body: data });
        setPending(false);
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as { error?: string } | null;
          setError(payload?.error ?? 'Could not upload the new version.');
          return;
        }
        form.reset();
        router.refresh();
      }}
    >
      {error && (
        <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-negative">
          {error}
        </p>
      )}
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">New version</span>
        <input
          name="file"
          type="file"
          accept={DOCUMENT_ACCEPT}
          required
          className="block w-full text-sm"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">Label</span>
          <input
            name="label"
            className="block h-10 w-full rounded-md border border-border px-3 text-sm"
          />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">Effective from</span>
          <input
            name="effectiveFrom"
            type="date"
            className="block h-10 w-full rounded-md border border-border px-3 text-sm"
          />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">Effective to</span>
          <input
            name="effectiveTo"
            type="date"
            className="block h-10 w-full rounded-md border border-border px-3 text-sm"
          />
        </label>
      </div>
      <p className="text-xs text-text-muted">
        Version dates describe this file. Document expiry is edited separately and is never
        overwritten.
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? 'Uploading…' : 'Upload new version'}
      </Button>
    </form>
  );
}
