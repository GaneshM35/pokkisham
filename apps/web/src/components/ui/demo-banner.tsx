import { FlaskConical } from 'lucide-react';

export function DemoBanner({ notice }: { notice: string }) {
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-text"
    >
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <p>
        <span className="font-semibold text-warning">Sample data. </span>
        {notice} Your family’s real records will replace this once data entry arrives (Milestone 3).
      </p>
    </div>
  );
}
