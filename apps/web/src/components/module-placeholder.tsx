import type { Metadata } from 'next';
import { Check } from 'lucide-react';
import type { AppModuleId } from '@pokkisham/shared-types';
import { NAV_ITEMS } from '@/components/shell/nav-items';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';

const PLANNED: Partial<Record<AppModuleId, string[]>> = {
  investments: [
    'Indian stocks, ETFs and mutual funds',
    'US stocks and ETFs with explicit exchange rates',
    'PPF, NPS, gold, fixed deposits and bonds',
    'Buy, sell, dividend and interest transactions',
    'Realised and unrealised gains; XIRR on dated cash flows',
  ],
  insurance: [
    'Term, life, health, accident, vehicle, home and travel policies',
    'Policyholder, insured members and nominees',
    'Premium schedule and renewal reminders',
    'Claims history and linked policy documents',
  ],
  documents: [
    'Private storage — never public links',
    'Categories, tags and per-document privacy',
    'Links to the assets and policies each document supports',
    'Search and filtering; version history later',
  ],
  calendar: [
    'Premiums, renewals, maturities and document expiry',
    'Tax deadlines and custom obligations',
    'Configurable reminder lead times',
    'Nothing marked paid without confirmation',
  ],
  family: [
    'Create a family workspace and invite members',
    'Roles: Family Admin, Member, Viewer and custom',
    'Per-record privacy: private, shared, family-wide, admin-only',
    'Revoke access without deleting financial history',
  ],
  reports: [
    'Net worth and allocation history',
    'Portfolio returns including XIRR',
    'Capital gains views (FIFO) kept separate from performance',
    'CSV and PDF exports',
  ],
};

function getModule(id: AppModuleId) {
  const mod = NAV_ITEMS.find((m) => m.id === id);
  if (!mod) throw new Error(`Unknown module: ${id}`);
  return mod;
}

export function moduleMetadata(id: AppModuleId): Metadata {
  return { title: getModule(id).label };
}

export function ModulePlaceholder({ id }: { id: AppModuleId }) {
  const mod = getModule(id);
  const Icon = mod.icon;
  const planned = PLANNED[id] ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={mod.label} />
      <Card className="p-6 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Icon className="size-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">Not built yet</h2>
              <Badge variant="accent">Planned · Milestone {mod.milestone}</Badge>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-muted">
              {mod.description}
            </p>
            {planned.length > 0 && (
              <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {planned.map((line) => (
                  <li key={line} className="flex items-start gap-2 text-sm text-text">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    {line}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
