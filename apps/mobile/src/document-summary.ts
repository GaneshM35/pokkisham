import { addDays, todayIn } from '@pokkisham/business-logic';
import type { DocumentListItem } from './document-data';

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
