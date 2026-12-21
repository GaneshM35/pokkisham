import type { DocumentCategory, RecordPrivacy } from '@pokkisham/shared-types';
import { PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  identity: 'Identity',
  insurance: 'Insurance',
  property: 'Property',
  investment: 'Investment',
  banking: 'Banking',
  tax: 'Tax',
  medical: 'Medical',
  legal: 'Legal',
  other: 'Other',
};

export function privacyLabel(privacy: RecordPrivacy): string {
  return PRIVACY_LEVEL_LABELS[privacy];
}

export function formatBytes(size: number | null): string {
  if (!size) return '—';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function privacyTone(privacy: RecordPrivacy): 'neutral' | 'primary' | 'warning' | 'accent' {
  if (privacy === 'family') return 'primary';
  if (privacy === 'shared') return 'accent';
  if (privacy === 'admin_only') return 'warning';
  return 'neutral';
}
