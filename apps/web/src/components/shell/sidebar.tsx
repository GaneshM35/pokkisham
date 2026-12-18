'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { brand } from '@pokkisham/ui-tokens';
import { Logo } from '@/components/brand/logo';
import { cn } from '@/lib/cn';
import { NAV_ITEMS, isActive } from './nav-items';

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-surface lg:flex">
      <div className="flex h-16 items-center px-5">
        <Link href="/" aria-label="Pokkisham overview">
          <Logo />
        </Link>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.path, pathname);
            const Icon = item.icon;
            return (
              <li key={item.id}>
                <Link
                  href={item.path}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'bg-primary-soft text-primary'
                      : 'text-text-muted hover:bg-surface-muted hover:text-text',
                  )}
                >
                  <Icon className="size-4.5 shrink-0" aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  {!item.available && (
                    <span className="text-[10px] font-medium tracking-wide text-text-subtle uppercase">
                      Soon
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-border px-5 py-4">
        <p className="text-xs leading-relaxed text-text-subtle">{brand.tagline}</p>
      </div>
    </aside>
  );
}
