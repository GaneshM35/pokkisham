import Link from 'next/link';
import { loadEquity } from '@pokkisham/api-client';
import { PageHeader } from '@/components/ui/page-header';
import { requireWorkspace } from '@/lib/workspace';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { Entry } from './entry';
export const metadata = { title: 'Investments' };
function Metrics({ values }: { values: Record<string, string> }) {
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
      {Object.entries(values).map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-text-muted">{k}</dt>
          <dd className="font-semibold tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
export default async function InvestmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string }>;
}) {
  const { active } = await requireWorkspace();
  const view = await loadEquity(
    await createSupabaseServerClient(),
    active.familyId,
    (await searchParams).account,
  );
  const d = view.detail;
  return (
    <div className="space-y-5 text-text">
      <PageHeader
        title="Indian equities & ETFs"
        description="Visible INR demat accounts only · Synthetic development data · Excludes family net worth"
      />
      <nav className="flex flex-wrap gap-2">
        {view.accounts.map((x) => (
          <Link
            className="rounded-full border border-border px-4 py-2 text-sm aria-current:bg-primary aria-current:text-white"
            aria-current={d?.account.id === x.id ? 'page' : undefined}
            href={'/investments?account=' + x.id}
            key={x.id}
          >
            {x.name}
          </Link>
        ))}
      </nav>
      {d ? (
        <section className="space-y-4 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-xl font-semibold">
            {d.account.name} · {d.account.privacy}
          </h2>
          <p className="text-sm text-text-muted">
            Manager {d.manager} · Legal owners {d.owners}
          </p>
          <Metrics values={d.metrics} />
          <p className="text-xs text-text-muted">
            Cash includes net receipts. Charges are reflected in cost and sale proceeds.
          </p>
        </section>
      ) : (
        <p>Select a visible account or open one below.</p>
      )}
      <Entry key={view.family + (d?.account.id ?? '')} view={view} />
      {d && (
        <>
          <h2 className="text-lg font-semibold">Holdings · {d.holdings.length}</h2>
          {!d.holdings.length && (
            <p>Add an opening position or fund the account before purchasing.</p>
          )}
          {d.holdings.map((h) => (
            <details
              key={h.id}
              open
              className="space-y-4 rounded-2xl border border-border bg-surface p-5"
            >
              <summary className="cursor-pointer font-semibold">
                {h.label} · {h.quantity} units
              </summary>
              <p className="text-sm text-text-muted">
                {h.quote} · Beneficial owners {h.owners}
              </p>
              <Metrics values={h.values} />
              <details className="text-sm">
                <summary>FIFO lots · {h.lots.length}</summary>
                {h.lots.map((l, i) => (
                  <p key={i}>{l}</p>
                ))}
              </details>
            </details>
          ))}
          <h2 className="text-lg font-semibold">Transactions & dividends</h2>
          <ol className="divide-y divide-border">
            {d.transactions.map((t) => (
              <li key={t.id} className="break-words py-3 text-sm">
                <strong>{t.title}</strong>
                <p className="text-text-muted">
                  {t.description} · {t.id.slice(0, 8)}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
      <details>
        <summary>Family listing history</summary>
        {view.history.map((h) => (
          <p key={h.id}>
            {h.isin} · {h.nse} {h.bse} · {h.valid_from} — {h.valid_to ?? 'current'}
          </p>
        ))}
      </details>
    </div>
  );
}
