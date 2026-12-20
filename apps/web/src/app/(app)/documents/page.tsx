import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@pokkisham/business-logic';
import { DocumentFilters } from '@/components/documents/document-filters';
import { PrivacyBadge } from '@/components/documents/privacy-badge';
import { ButtonLink } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadFamilyPeople, loadVisibleDocuments, summarizeDocuments } from '@/lib/document-data';
import { DOCUMENT_CATEGORY_LABELS } from '@/lib/document-labels';
import { parseDocumentListFilters } from '@/lib/document-query';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Documents' };

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { active, permissions } = await requireWorkspace();
  const filters = parseDocumentListFilters(await searchParams);
  const [people, documents, dashboardDocs] = await Promise.all([
    loadFamilyPeople(active.familyId),
    loadVisibleDocuments(active.familyId, filters),
    loadVisibleDocuments(active.familyId, parseDocumentListFilters({})),
  ]);
  const summary = summarizeDocuments(dashboardDocs);
  const peopleById = new Map(people.map((person) => [person.id, person.displayName]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        description="Private family records you are allowed to see. Counts and search never include hidden documents."
        action={
          permissions.has('create') ? (
            <ButtonLink href="/documents/new">Add document</ButtonLink>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">Total</p>
          <p className="mt-2 text-2xl font-semibold">{summary.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">
            Missing file
          </p>
          <p className="mt-2 text-2xl font-semibold">{summary.missingFile}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">
            Expiring soon
          </p>
          <p className="mt-2 text-2xl font-semibold">{summary.expiring.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">
            Renewal soon
          </p>
          <p className="mt-2 text-2xl font-semibold">{summary.renewing.length}</p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="By category" description="Visible documents only." />
          <CardBody>
            {summary.byCategory.length === 0 ? (
              <p className="text-sm text-text-muted">No documents yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {summary.byCategory.map(([category, count]) => (
                  <li key={category} className="flex justify-between gap-3">
                    <span>
                      {DOCUMENT_CATEGORY_LABELS[category as keyof typeof DOCUMENT_CATEGORY_LABELS]}
                    </span>
                    <span className="text-text-muted">{count}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recently added" />
          <CardBody>
            <DocLinks items={summary.recent} empty="Nothing added yet." />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Expiring or renewing"
            description="Uses document expiry and renewal dates, not version effective dates."
          />
          <CardBody className="space-y-3">
            <DocLinks
              items={summary.expiring}
              empty="No documents expire in the next 30 days."
              date={(doc) => doc.expiresOn}
            />
            <DocLinks
              items={summary.renewing}
              empty="No renewals in the next 30 days."
              date={(doc) => doc.renewalOn}
            />
          </CardBody>
        </Card>
      </div>

      <DocumentFilters filters={filters} people={people} />

      <Card>
        <CardHeader
          title={filters.archived ? 'Archived documents' : 'All documents'}
          description={`${documents.length} visible ${documents.length === 1 ? 'record' : 'records'}`}
        />
        <CardBody className="overflow-x-auto pt-2">
          {documents.length === 0 ? (
            <p className="py-6 text-sm text-text-muted">No documents match these filters.</p>
          ) : (
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="text-xs tracking-wide text-text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">Title</th>
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 font-medium">Privacy</th>
                  <th className="py-2 pr-3 font-medium">Manager</th>
                  <th className="py-2 font-medium">Expiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {documents.map((doc) => (
                  <tr key={doc.id}>
                    <td className="py-3 pr-3">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {doc.title}
                      </Link>
                      {doc.tags.length > 0 && (
                        <p className="text-xs text-text-muted">{doc.tags.join(' · ')}</p>
                      )}
                    </td>
                    <td className="py-3 pr-3">{DOCUMENT_CATEGORY_LABELS[doc.category]}</td>
                    <td className="py-3 pr-3">
                      <PrivacyBadge privacy={doc.privacy} />
                    </td>
                    <td className="py-3 pr-3">{peopleById.get(doc.managedByMemberId) ?? '—'}</td>
                    <td className="py-3">{doc.expiresOn ? formatDate(doc.expiresOn) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function DocLinks({
  items,
  empty,
  date,
}: {
  items: { id: string; title: string; expiresOn: string | null; renewalOn: string | null }[];
  empty: string;
  date?: (doc: { expiresOn: string | null; renewalOn: string | null }) => string | null;
}) {
  if (items.length === 0) return <p className="text-sm text-text-muted">{empty}</p>;
  return (
    <ul className="space-y-2 text-sm">
      {items.map((doc) => (
        <li key={doc.id} className="flex justify-between gap-3">
          <Link href={`/documents/${doc.id}`} className="truncate text-primary hover:underline">
            {doc.title}
          </Link>
          {date?.(doc) && (
            <span className="shrink-0 text-text-muted">{formatDate(date(doc)!)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
