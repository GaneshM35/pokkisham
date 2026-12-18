import { MONTH_SHORT_NAMES, type FamilyOverview } from '@pokkisham/business-logic';
import { REMINDER_KIND_LABELS } from '@pokkisham/shared-types';
import { Amount } from '@/components/ui/amount';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';

function StatusBadge({ status, days }: { status: string; days: number }) {
  if (status === 'overdue') {
    return <Badge variant="negative">Overdue {Math.abs(days)}d · unconfirmed</Badge>;
  }
  if (status === 'due_today') return <Badge variant="warning">Due today</Badge>;
  return <Badge variant={days <= 7 ? 'accent' : 'neutral'}>In {days} days</Badge>;
}

export function RemindersCard({ data }: { data: FamilyOverview }) {
  return (
    <Card className="flex flex-col">
      <CardHeader title="Upcoming reminders" description="Overdue and next 45 days" />
      <CardBody className="flex-1">
        {data.reminders.length === 0 ? (
          <p className="text-sm text-text-muted">Nothing due in the next 45 days.</p>
        ) : (
          <ul className="space-y-3.5">
            {data.reminders.map((r) => {
              const [, month = '1', day = '1'] = r.dueDate.split('-');
              return (
                <li key={r.id} className="flex items-start gap-3">
                  <div className="flex w-10 shrink-0 flex-col items-center rounded-md border border-border py-1 leading-none">
                    <span className="text-[10px] font-medium text-text-muted uppercase">
                      {MONTH_SHORT_NAMES[Number(month) - 1]}
                    </span>
                    <span className="mt-0.5 text-sm font-semibold tabular-nums">{Number(day)}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-sm font-medium text-text">{r.title}</p>
                      <StatusBadge status={r.status} days={r.daysUntilDue} />
                    </div>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {REMINDER_KIND_LABELS[r.kind]}
                      {r.ownerName && ` · ${r.ownerName}`}
                      {r.amount && (
                        <>
                          {' · '}
                          <Amount value={r.amount} decimals={0} />
                        </>
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
      <CardFooter>Reminders are only marked done when a family member confirms them.</CardFooter>
    </Card>
  );
}
