import type { RecordPrivacy } from '@pokkisham/shared-types';
import { Badge } from '@/components/ui/badge';
import { privacyLabel } from '@/lib/document-labels';

const VARIANT: Record<RecordPrivacy, 'neutral' | 'primary' | 'accent' | 'warning'> = {
  private: 'neutral',
  shared: 'accent',
  family: 'primary',
  admin_only: 'warning',
};

export function PrivacyBadge({ privacy }: { privacy: RecordPrivacy }) {
  return <Badge variant={VARIANT[privacy]}>{privacyLabel(privacy)}</Badge>;
}
