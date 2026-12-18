import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { dec, formatPercent, type FamilyOverview } from '@pokkisham/business-logic';
import { Amount } from '@/components/ui/amount';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';

function Kpi({
  label,
  children,
  footnote,
  emphasis = false,
  className,
}: {
  label: string;
  children: React.ReactNode;
  footnote: React.ReactNode;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <Card
      className={cn('flex flex-col gap-2 p-4 sm:p-5', emphasis && 'border-primary/25', className)}
    >
      <p className="text-xs font-medium tracking-wide text-text-muted uppercase">{label}</p>
      <div className="text-[22px] leading-8 font-semibold tracking-tight text-text sm:text-[26px]">
        {children}
      </div>
      <p className="text-xs text-text-muted">{footnote}</p>
    </Card>
  );
}

export function KpiGrid({ data }: { data: FamilyOverview }) {
  const { netWorth, investments } = data;
  const gain = !dec(investments.absoluteReturn.amount).isNegative();
  const Arrow = gain ? ArrowUpRight : ArrowDownRight;

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 min-[1360px]:grid-cols-4">
      <Kpi
        label="Family net worth"
        emphasis
        className="col-span-2 sm:col-span-1"
        footnote={
          <>
            <Amount value={netWorth.totalAssets} compact /> assets −{' '}
            <Amount value={netWorth.totalLiabilities} compact /> liabilities
          </>
        }
      >
        <Amount value={netWorth.netWorth} compact />
      </Kpi>

      <Kpi label="Investment value" footnote={`${investments.holdingCount} holdings`}>
        <Amount value={investments.currentValue} compact />
      </Kpi>

      <Kpi label="Invested amount" footnote="Net cost of current holdings">
        <Amount value={investments.investedAmount} compact />
      </Kpi>

      <Kpi
        label="Overall returns"
        footnote="Absolute return on cost · not annualised"
        className="col-span-2 sm:col-span-1"
      >
        <span
          className={cn(
            'inline-flex items-center gap-1.5',
            gain ? 'text-positive' : 'text-negative',
          )}
        >
          <Amount value={investments.absoluteReturn} compact signDisplay="always" />
          {investments.absoluteReturnPercent && (
            <span className="inline-flex items-center text-sm font-medium">
              <Arrow className="size-4" aria-hidden />
              {formatPercent(investments.absoluteReturnPercent, { decimals: 1 })}
            </span>
          )}
        </span>
      </Kpi>
    </div>
  );
}
