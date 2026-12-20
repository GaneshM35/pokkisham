import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CreateDocumentForm } from '@/components/documents/create-document-form';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadFamilyPeople } from '@/lib/document-data';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Add document' };

export default async function NewDocumentPage() {
  const { active, permissions } = await requireWorkspace();
  if (!permissions.has('create')) redirect('/documents');
  const people = await loadFamilyPeople(active.familyId);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Add document"
        description="Create the record first. You can attach a file now or later. Files stay private."
      />
      <Card>
        <CardHeader title="Document details" />
        <CardBody>
          <CreateDocumentForm
            familyId={active.familyId}
            currentMemberId={active.memberId}
            people={people}
          />
        </CardBody>
      </Card>
    </div>
  );
}
