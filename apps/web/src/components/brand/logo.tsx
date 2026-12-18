import { brand, colors } from '@pokkisham/ui-tokens';
import { cn } from '@/lib/cn';

/** The brand mark keeps fixed colours in both themes, like an app icon. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8 shrink-0', className)}>
      <rect width="32" height="32" rx="8" fill={colors.light.primary} />
      <path
        d="M16 6.5 24.5 12 16 25.5 7.5 12Z M7.5 12h17 M12.5 12 16 25.5 19.5 12 M12.5 12 16 6.5 19.5 12"
        fill="none"
        stroke={colors.dark.accent}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ showTamil = true }: { showTamil?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      <div className="leading-none">
        <div className="text-[15px] font-semibold tracking-[0.18em] text-text">{brand.name}</div>
        {showTamil && <div className="mt-1 text-xs text-text-muted">{brand.tamilName}</div>}
      </div>
    </div>
  );
}
