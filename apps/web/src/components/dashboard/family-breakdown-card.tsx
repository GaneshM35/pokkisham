import { D, dec, formatPercent, type FamilyOverview } from '@pokkisham/business-logic';
import { Amount } from '@/components/ui/amount';
import { InitialAvatar } from '@/components/ui/avatar';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/cn';

export function FamilyBreakdownCard({
  data,
  className,
}: {
  data: FamilyOverview;
  className?: string;
}) {
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader title="Family breakdown" description="Net worth by legal owner" />
      <CardBody className="flex-1">
        <ul className="space-y-4">
          {data.members.map((member) => {
            const share = member.shareOfFamilyPercent;
            const width = share ? D.max(0, D.min(100, dec(share))).toFixed(2) : '0';
            const negative = dec(member.netWorth.amount).isNegative();
            return (
              <li key={member.memberId}>
                <div className="flex items-center gap-3">
                  <InitialAvatar name={member.displayName} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text">{member.displayName}</p>
                    <p className="text-xs text-text-muted">{member.relationship}</p>
                  </div>
                  <div className="text-right">
                    <Amount
                      value={member.netWorth}
                      compact
                      className={cn('text-sm font-semibold', negative && 'text-negative')}
                    />
                    <p className="text-xs text-text-muted tabular-nums">
                      {share ? `${formatPercent(share, { decimals: 1 })} of family` : '—'}
                    </p>
                  </div>
                </div>
                <div className="mt-2 ml-11 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${width}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </CardBody>
      <CardFooter>Jointly owned assets and loans are split by each owner’s legal share.</CardFooter>
    </Card>
  );
}
