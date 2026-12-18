import { dec, formatPercent, type FamilyOverview } from '@pokkisham/business-logic';
import { chartColors } from '@pokkisham/ui-tokens';
import { Amount } from '@/components/ui/amount';
import { Card, CardBody, CardHeader } from '@/components/ui/card';

const colorVar = (i: number) => `var(--pk-chart-${(i % chartColors.light.length) + 1})`;

export function AllocationCard({ data, className }: { data: FamilyOverview; className?: string }) {
  const { allocation } = data;

  return (
    <Card className={className}>
      <CardHeader title="Asset allocation" description="All family assets by current value" />
      <CardBody>
        <div
          className="flex h-3 w-full overflow-hidden rounded-full bg-surface-muted"
          role="img"
          aria-label={allocation
            .map((s) => `${s.label} ${formatPercent(s.percent, { decimals: 1 })}`)
            .join(', ')}
        >
          {allocation.map((slice, i) => (
            <div
              key={slice.assetClass}
              className="h-full border-r-2 border-surface last:border-r-0"
              style={{ width: `${dec(slice.percent).toFixed(3)}%`, backgroundColor: colorVar(i) }}
            />
          ))}
        </div>

        <ul className="mt-5 grid gap-x-8 gap-y-3 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          {allocation.map((slice, i) => (
            <li key={slice.assetClass} className="flex items-center gap-3 text-sm">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: colorVar(i) }}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate text-text">{slice.label}</span>
              <span className="w-12 text-right text-text-muted tabular-nums">
                {formatPercent(slice.percent, { decimals: 1 })}
              </span>
              <Amount value={slice.value} compact className="w-20 text-right font-medium" />
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
