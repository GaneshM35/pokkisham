'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

/** Minimal disclosure menu: closes on outside click and Escape. */
export function Popover({
  trigger,
  label,
  align = 'left',
  children,
}: {
  trigger: React.ReactNode;
  label: string;
  align?: 'left' | 'right';
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm hover:bg-surface-muted"
      >
        {trigger}
      </button>
      {open && (
        <div
          id={id}
          className={cn(
            'absolute top-full z-40 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-surface p-1.5 shadow-lg',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}
