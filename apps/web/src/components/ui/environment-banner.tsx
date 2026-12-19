import { environmentNotice } from '@pokkisham/validation';
import { appEnvironment } from '@/lib/env';

export function EnvironmentBanner() {
  const notice = environmentNotice(appEnvironment);
  if (!notice) return null;
  return (
    <div
      role="note"
      className="border-b border-warning/30 bg-warning-soft px-4 py-1.5 text-center text-xs font-medium text-text"
    >
      {notice}
    </div>
  );
}
