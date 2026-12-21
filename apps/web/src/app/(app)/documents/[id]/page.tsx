import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate } from '@pokkisham/business-logic';
import { PrivacyBadge } from '@/components/documents/privacy-badge';
import {
  ArchiveForm,
  GrantForm,
  GrantList,
  MakeCurrentButton,
  ManagerForm,
  OwnersForm,
  PrivacyForm,
} from '@/components/documents/share-forms';
import { VersionUpload } from '@/components/documents/version-upload';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { isPreviewableImage } from '@/lib/document-bytes';
import { loadActiveMemberIds, loadDocumentDetail, loadFamilyPeople } from '@/lib/document-data';
import { DOCUMENT_CATEGORY_LABELS, formatBytes } from '@/lib/document-labels';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Document' };

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active, permissions } = await requireWorkspace();
  const [document, people, activeMemberIds] = await Promise.all([
    loadDocumentDetail(active.familyId, id, active.memberId, {
      edit: permissions.has('edit'),
      delete: permissions.has('delete'),
    }),
    loadFamilyPeople(active.familyId),
    loadActiveMemberIds(active.familyId),
  ]);
  if (!document) notFound();

  const peopleById = new Map(people.map((person) => [person.id, person.displayName]));
  const current = document.versions.find((version) => version.id === document.currentVersionId);
  const available = document.versions.filter((version) => version.status === 'available');

  return (
    <div className="space-y-6">
      <PageHeader
        title={document.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{DOCUMENT_CATEGORY_LABELS[document.category]}</span>
            <PrivacyBadge privacy={document.privacy} />
            {document.archivedAt && <Badge variant="warning">Archived</Badge>}
          </span>
        }
        action={
          document.canEdit ? (
            <ButtonLink href={`/documents/${document.id}/edit`} variant="secondary">
              Edit details
            </ButtonLink>
          ) : null
        }
      />

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Details" />
          <CardBody className="space-y-3 text-sm">
            <p className="whitespace-pre-wrap text-text">
              {document.description || 'No description yet.'}
            </p>
            {document.tags.length > 0 && (
              <p className="text-text-muted">Tags: {document.tags.join(' · ')}</p>
            )}
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-text-muted uppercase">Legal owners</dt>
                <dd>
                  {document.ownerMemberIds
                    .map((ownerId) => peopleById.get(ownerId) ?? 'Member')
                    .join(', ') || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Record manager</dt>
                <dd>{peopleById.get(document.managedByMemberId) ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Expiry</dt>
                <dd>{document.expiresOn ? formatDate(document.expiresOn) : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Renewal</dt>
                <dd>{document.renewalOn ? formatDate(document.renewalOn) : '—'}</dd>
              </div>
            </dl>
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Current file" />
          <CardBody className="space-y-3">
            {!current ? (
              <p className="text-sm text-text-muted">No verified file yet.</p>
            ) : (
              <>
                {isPreviewableImage(current.mimeType) && (
                  // Same-origin stream; the signed Storage URL never reaches the browser.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/documents/versions/${current.id}/file?disposition=inline`}
                    alt=""
                    className="max-h-64 w-full rounded-md border border-border object-contain"
                  />
                )}
                <p className="text-sm">
                  Version {current.versionNumber}
                  {current.originalFilename ? ` · ${current.originalFilename}` : ''}
                </p>
                <ButtonLink href={`/api/documents/versions/${current.id}/file`}>
                  Download
                </ButtonLink>
              </>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Version history"
          description="Each upload adds a version. Earlier files stay available and are never overwritten."
        />
        <CardBody className="space-y-4">
          {document.versions.length === 0 ? (
            <p className="text-sm text-text-muted">No versions yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {document.versions.map((version) => (
                <li
                  key={version.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      Version {version.versionNumber}
                      {version.id === document.currentVersionId ? ' · current' : ''}
                    </p>
                    <p className="text-xs text-text-muted">
                      {version.status}
                      {version.versionLabel ? ` · ${version.versionLabel}` : ''}
                      {` · ${formatBytes(version.sizeBytes)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {version.status === 'available' && (
                      <ButtonLink
                        href={`/api/documents/versions/${version.id}/file`}
                        variant="secondary"
                        size="sm"
                      >
                        Download
                      </ButtonLink>
                    )}
                    {document.canEdit &&
                      version.status === 'available' &&
                      version.id !== document.currentVersionId && (
                        <MakeCurrentButton documentId={document.id} versionId={version.id} />
                      )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {document.canEdit && <VersionUpload documentId={document.id} />}
        </CardBody>
      </Card>

      {document.canShare && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Privacy"
              description="Only stewards can change who can see this record."
            />
            <CardBody>
              <PrivacyForm documentId={document.id} privacy={document.privacy} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Sharing"
              description="Editors cannot grant themselves more access."
            />
            <CardBody className="space-y-4">
              {document.privacy !== 'shared' && (
                <p className="text-sm text-text-muted">
                  Set privacy to shared before granting selected members access.
                </p>
              )}
              <GrantList documentId={document.id} grants={document.grants} people={people} />
              {document.privacy === 'shared' && (
                <GrantForm
                  documentId={document.id}
                  people={people.filter(
                    (person) =>
                      person.id !== active.memberId && activeMemberIds.includes(person.id),
                  )}
                />
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Owners" />
            <CardBody>
              <OwnersForm
                documentId={document.id}
                people={people}
                ownerMemberIds={document.ownerMemberIds}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Manager" />
            <CardBody className="space-y-4">
              <ManagerForm
                documentId={document.id}
                people={people}
                managerId={document.managedByMemberId}
              />
              {document.canArchive && <ArchiveForm documentId={document.id} />}
            </CardBody>
          </Card>
        </div>
      )}

      <p className="text-sm">
        <Link href="/documents" className="text-primary hover:underline">
          Back to documents
        </Link>
      </p>
      {available.length === 0 && document.canEdit && (
        <p className="text-sm text-text-muted">Upload a PDF or image to complete this record.</p>
      )}
    </div>
  );
}
