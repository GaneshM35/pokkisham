import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { EditMetadataForm, EditTitleForm } from '@/components/documents/edit-document-forms';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadDocumentDetail } from '@/lib/document-data';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Edit document' };

export default async function EditDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active, permissions } = await requireWorkspace();
  const document = await loadDocumentDetail(active.familyId, id, active.memberId, {
    edit: permissions.has('edit'),
    delete: permissions.has('delete'),
  });
  if (!document) notFound();
  if (!document.canEdit) redirect(`/documents/${id}`);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={`Edit ${document.title}`}
        description="Editors can change details. Sharing stays with stewards."
      />
      <Card>
        <CardHeader title="Title and category" />
        <CardBody>
          <EditTitleForm
            documentId={document.id}
            title={document.title}
            category={document.category}
          />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Description, tags and dates" />
        <CardBody>
          <EditMetadataForm
            documentId={document.id}
            description={document.description}
            tags={document.tags}
            expiresOn={document.expiresOn}
            renewalOn={document.renewalOn}
          />
        </CardBody>
      </Card>
    </div>
  );
}
