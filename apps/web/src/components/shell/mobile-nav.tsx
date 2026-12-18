'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Ellipsis, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { NAV_ITEMS, PRIMARY_MOBILE_IDS, isActive } from './nav-items';

const primary = NAV_ITEMS.filter((i) => PRIMARY_MOBILE_IDS.includes(i.id));
const secondary = NAV_ITEMS.filter((i) => !PRIMARY_MOBILE_IDS.includes(i.id));

export function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const moreActive = secondary.some((i) => isActive(i.path, pathname));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More"
        >
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-border bg-surface px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+5rem)]">
            <div className="mb-2 flex items-center justify-between px-2">
              <span className="text-sm font-semibold">More</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-2 text-text-muted hover:bg-surface-muted"
                aria-label="Close menu"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <ul className="grid grid-cols-2 gap-2">
              {secondary.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path, pathname);
                return (
                  <li key={item.id}>
                    <Link
                      href={item.path}
                      onClick={() => setOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-3 rounded-lg border px-3 py-3 text-sm font-medium',
                        active
                          ? 'border-primary/30 bg-primary-soft text-primary'
                          : 'border-border text-text',
                      )}
                    >
                      <Icon className="size-4.5" aria-hidden />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {primary.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.path, pathname);
            return (
              <li key={item.id}>
                <Link
                  href={item.path}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium',
                    active ? 'text-primary' : 'text-text-muted',
                  )}
                >
                  <Icon className="size-5" aria-hidden />
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className={cn(
                'flex w-full flex-col items-center gap-1 py-2.5 text-[11px] font-medium',
                open || moreActive ? 'text-primary' : 'text-text-muted',
              )}
            >
              <Ellipsis className="size-5" aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}
