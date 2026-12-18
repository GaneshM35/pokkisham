import { daysBetween, formatDate, type FamilyOverview } from '@pokkisham/business-logic';
import { InitialAvatar } from '@/components/ui/avatar';
import { Card, CardBody, CardHeader } from '@/components/ui/card';

function when(occurredAt: string, today: string): string {
  const date = occurredAt.slice(0, 10);
  const time = occurredAt.slice(11, 16);
  const ago = daysBetween(date, today);
  if (ago === 0) return `Today, ${time}`;
  if (ago === 1) return `Yesterday, ${time}`;
  if (ago < 7) return `${ago} days ago`;
  return formatDate(date);
}

export function ActivityCard({ data }: { data: FamilyOverview }) {
  return (
    <Card>
      <CardHeader title="Recent activity" description="Changes across the family workspace" />
      <CardBody>
        <ol className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          {data.activity.map((item) => (
            <li key={item.id} className="flex gap-3">
              <InitialAvatar name={item.actorName} className="size-7 text-[11px]" />
              <div className="min-w-0">
                <p className="text-sm text-text">{item.summary}</p>
                <p className="mt-0.5 text-xs text-text-muted">
                  {item.actorName} · {when(item.occurredAt, data.today)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
