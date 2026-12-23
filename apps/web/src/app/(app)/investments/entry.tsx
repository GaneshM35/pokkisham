'use client';
import { useState, useTransition } from 'react';
import {
  availableOperations,
  equityFields,
  operations,
  type EquityView,
  type Operation,
} from '@pokkisham/api-client';
import { save } from './save';
export function Entry({ view }: { view: EquityView }) {
  const [selected, set] = useState<Operation | ''>('');
  const [message, say] = useState('');
  const [pending, start] = useTransition();
  const [search, filter] = useState('');
  const style = 'block mt-1 w-full rounded-lg border border-border bg-surface p-2 text-sm';
  return (
    <section className="rounded-2xl border border-border p-4">
      <label className="font-semibold">
        Manage investments
        <select
          disabled={pending}
          className={style}
          value={selected}
          onChange={(e) => {
            set(e.target.value as Operation);
            say('');
            filter('');
          }}
        >
          <option value="">Choose an action</option>
          {availableOperations(view).map((k) => (
            <option value={k} key={k}>
              {operations[k]}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <form
          key={selected}
          className="mt-4 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<
              string,
              string
            >;
            start(async () => {
              const ok = await save(view.family, view.detail?.account.id ?? '', selected, values);
              say(
                ok
                  ? 'Saved.'
                  : 'Unable to save. Check permissions, required values, balances, dates and unique references.',
              );
              if (ok) set('');
            });
          }}
        >
          {equityFields(view, selected).map((f) => (
            <div key={f.key}>
              {f.key === 'instrument' && (
                <input
                  className={style}
                  aria-label="Search instruments"
                  placeholder="Search ISIN, symbol or name"
                  value={search}
                  onChange={(e) => filter(e.target.value)}
                />
              )}
              <label className="text-sm">
                {f.label}
                {!f.optional && ' *'}
                {f.options ? (
                  <select required={!f.optional} name={f.key} className={style}>
                    <option value="">Choose…</option>
                    {f.options
                      .filter(
                        (x) =>
                          f.key !== 'instrument' ||
                          x.label.toLowerCase().includes(search.toLowerCase()),
                      )
                      .map((o) => (
                        <option value={o.id} key={o.id}>
                          {o.label}
                        </option>
                      ))}
                  </select>
                ) : (
                  <input
                    autoComplete="off"
                    name={f.key}
                    required={!f.optional}
                    className={style}
                    type={['date', 'acquired', 'settlement'].includes(f.key) ? 'date' : 'text'}
                  />
                )}
              </label>
            </div>
          ))}
          <label className="sm:col-span-2 text-sm">
            <input type="checkbox" required /> Confirm {operations[selected]}
            {view.detail ? ' · ' + view.detail.account.name : ''}. Family listings and prices are
            visible to family members. Corrections must include all replacement details. For trades,
            confirm all charges are known and blank charges are zero.
          </label>
          <button disabled={pending} className="rounded-lg bg-primary p-3 font-semibold text-white">
            {pending ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}
      <p role="status" className="text-sm">
        {message}
      </p>
    </section>
  );
}
