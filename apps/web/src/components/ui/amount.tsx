import { formatMoney, type FormatMoneyOptions } from '@pokkisham/business-logic';
import type { Money } from '@pokkisham/shared-types';
import { cn } from '@/lib/cn';

/**
 * Renders a monetary value with tabular figures. Compact values expose the
 * exact amount via tooltip and to assistive technology.
 */
export function Amount({
  value,
  className,
  ...options
}: FormatMoneyOptions & { value: Money; className?: string }) {
  const exact = formatMoney(value);
  const display = formatMoney(value, options);
  return (
    <span
      className={cn('tabular-nums whitespace-nowrap', className)}
      title={display === exact ? undefined : exact}
    >
      {display}
    </span>
  );
}
