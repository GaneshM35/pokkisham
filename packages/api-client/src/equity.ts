import type { PokkishamClient } from './index';
import type { InvestmentPosting, RecordPrivacy, Money } from '@pokkisham/shared-types';
import {
  apportion,
  replayInvestmentLedger,
  selectEquityQuote,
  todayIn,
  formatMoney,
  type EquityQuote,
} from '@pokkisham/business-logic';

type Client = PokkishamClient;
function data<T>(response: { error: unknown; data: T | null }): T {
  if (response.error || response.data === null) throw Error('Unable to load investments');
  return response.data;
}
const money = (m: Money | null) => (m ? formatMoney(m) : 'Incomplete');
export async function loadEquity(c: Client, family: string, requested = '') {
  const [accounts, people, listings, names] = await Promise.all([
    c
      .from('investment_accounts')
      .select('id,name,privacy,opened_on,managed_by_member_id')
      .eq('family_id', family)
      .eq('account_currency', 'INR')
      .eq('account_kind', 'demat')
      .is('archived_at', null)
      .order('name'),
    c.from('family_members').select('id,display_name').eq('family_id', family),
    c
      .from('indian_listings')
      .select('*')
      .eq('family_id', family)
      .order('valid_from', { ascending: false }),
    c.from('instruments').select('id,name,instrument_kind').eq('family_id', family),
  ]);
  const list = data(accounts),
    members = data(people),
    history = data(listings);
  const instruments = history
    .filter((x) => !x.valid_to)
    .map((x) => {
      const instrument = data(names).find((n) => n.id === x.instrument_id);
      return {
        id: x.instrument_id,
        label: [instrument?.name, x.isin, x.nse && 'NSE ' + x.nse, x.bse && 'BSE ' + x.bse]
          .filter(Boolean)
          .join(' · '),
        kind: instrument?.instrument_kind ?? 'equity',
      };
    });
  const account = list.find((x) => x.id === requested) ?? (!requested ? list[0] : undefined);
  const common = { family, accounts: list, members, instruments, history };
  if (!account) return { ...common, detail: null };
  const id = account.id;
  const [ledger, positions, quotes, values, owners, benefits, grants] = await Promise.all([
    c.rpc('investment_ledger', { p_account: id }),
    c.from('investment_holdings').select('id,instrument_id').eq('account_id', id),
    c
      .from('market_prices')
      .select('instrument_id,price_date,price_text')
      .eq('family_id', family)
      .eq('currency', 'INR')
      .order('price_date', { ascending: false }),
    c
      .from('account_valuations')
      .select('holding_id,valued_on,price_text,source,recorded_at')
      .eq('account_id', id)
      .order('valued_on', { ascending: false }),
    c
      .from('investment_account_owners')
      .select('member_id,share_text')
      .eq('account_id', id)
      .is('effective_to', null),
    c
      .from('investment_holding_owners')
      .select('holding_id,member_id,share_text')
      .eq('account_id', id)
      .is('effective_to', null),
    c
      .from('record_access_grants')
      .select('id,grantee_member_id,access_level')
      .eq('record_type', 'investment')
      .eq('record_id', id)
      .is('revoked_at', null),
  ]);
  const events = data(ledger),
    cancelled = new Set(events.map((e) => e.reverses));
  const label = (h: string) =>
    instruments.find((x) => x.id === data(positions).find((p) => p.id === h)?.instrument_id)
      ?.label ?? 'Curated instrument ' + h.slice(0, 8);
  const person = (m: string) => members.find((x) => x.id === m)?.display_name ?? 'Member';
  const shares = (rows: { member_id: string; share_text: string }[], value?: Money | null) => {
    const weights = rows.map((row) => ({ memberId: row.member_id, sharePercent: row.share_text }));
    return rows
      .map(
        (x) =>
          person(x.member_id) +
          ' ' +
          x.share_text +
          '%' +
          (value ? ' (' + money(apportion(value, weights, x.member_id)) + ')' : ''),
      )
      .join(' · ');
  };
  const prices = new Map<string, Money>(),
    asOf = todayIn();
  const selected = new Map<string, string>();
  for (const h of data(positions)) {
    const candidates: EquityQuote[] = data(quotes)
      .filter((q) => q.instrument_id === h.instrument_id)
      .map((q) => ({ price: q.price_text, date: q.price_date, source: 'manual' }));
    for (const v of data(values))
      if (v.holding_id === h.id && v.price_text !== null)
        candidates.push({
          price: v.price_text,
          date: v.valued_on,
          source: v.source === 'statement' ? 'statement' : 'manual_override',
          recorded: v.recorded_at,
        });
    const action = events
      .filter(
        (e) =>
          !cancelled.has(e.id) &&
          ['split', 'bonus'].includes(e.type) &&
          e.lines.some((l) => l.holding === h.id),
      )
      .at(-1);
    const quote = selectEquityQuote(candidates, asOf, action?.date);
    if (quote) {
      prices.set(h.id, quote.value);
      selected.set(
        h.id,
        [
          quote.stale ? 'Stale' : 'Current',
          quote.date,
          quote.source === 'manual' ? 'family manual' : quote.source,
          '₹' + quote.price,
        ].join(' · '),
      );
    }
  }
  const replay = replayInvestmentLedger('INR', events, prices);
  const metrics = {
    Cash: money(replay.cash),
    'Gross dividends': money(replay.grossIncome),
    Withheld: money(replay.withheld),
    Deductions: money(replay.deductions),
    'Net income': money(replay.income),
    'Trade charges': money(replay.charges),
  };
  const holdings = replay.holdings.map((h) => ({
    id: h.holding,
    label: label(h.holding),
    quantity: h.quantity,
    quote: selected.get(h.holding) ?? 'Missing price',
    owners: shares(
      data(benefits).filter((x) => x.holding_id === h.holding),
      h.currentValue.value,
    ),
    values: {
      'Remaining cost': money(h.remainingCost.value),
      'Market value': money(h.currentValue.value),
      'Realized P/L': money(h.realized.value),
      'Unrealized P/L': money(h.unrealized.value),
    },
    lots: h.lots.map((l) =>
      [l.acquired ?? 'Unknown date', l.quantity + ' units', money(l.cost.value)].join(' · '),
    ),
  }));
  const transactions = events
    .map((e) => {
      const holding = e.lines.find((l) => l.holding)?.holding;
      const active = e.type !== 'reversal' && !cancelled.has(e.id);
      return {
        id: e.id,
        active,
        reference: e.reference,
        type: e.type,
        title: [e.date, e.type, e.reference || e.id.slice(0, 8), holding && label(holding)]
          .filter(Boolean)
          .join(' · '),
        description: [
          e.source,
          e.replaces && 'Corrects ' + e.replaces.slice(0, 8),
          e.reverses && 'Reverses ' + e.reverses.slice(0, 8),
          cancelled.has(e.id) && 'Reversed',
          e.numerator && e.numerator + ':' + e.denominator,
          ...e.lines
            .filter((l) => l.kind !== 'transfer_lot')
            .map((l) =>
              [
                l.kind === 'cost_adjust' ? 'deductions' : l.kind,
                l.quantity && l.quantity + ' units',
                l.price && '@ ' + l.price,
                l.amount !== null && '₹' + l.amount,
              ]
                .filter(Boolean)
                .join(' '),
            ),
          ...e.charges.map((x) => x.kind + ' ₹' + x.amount),
        ]
          .filter(Boolean)
          .join(' · '),
      };
    })
    .reverse();
  return {
    ...common,
    detail: {
      account,
      metrics,
      holdings,
      transactions,
      owners: shares(data(owners)),
      manager: person(account.managed_by_member_id),
      grants: data(grants).map((g) => ({
        id: g.id,
        label: person(g.grantee_member_id) + ' · ' + g.access_level,
      })),
    },
  };
}
export type EquityView = Awaited<ReturnType<typeof loadEquity>>;
export type Inputs = Record<string, string>;
export const operations = {
  account: 'Open demat account',
  listing: 'Add family instrument',
  relist: 'Change dated listing',
  quote: 'Family price',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  opening_position: 'Opening position',
  buy: 'Delivery purchase',
  sell: 'Delivery sale',
  dividend: 'Dividend',
  split: 'Split or consolidation',
  bonus: 'Bonus shares',
  rights: 'Rights subscription',
  transfer: 'Transfer units',
  undoTransfer: 'Reverse transfer',
  reversal: 'Reverse event',
  valuation: 'Private valuation',
  manage: 'Account settings',
  owners: 'Legal ownership',
  benefits: 'Beneficial ownership',
  grant: 'Share access',
  revoke: 'Revoke access',
  archive: 'Archive account',
};
export type Operation = keyof typeof operations;
const chargeNames = ['brokerage', 'stt', 'gst', 'stamp', 'exchange', 'sebi', 'other'];
export function equityFields(view: EquityView, op: Operation) {
  const d = view.detail;
  type Option = { id: string; label: string };
  const fields: { key: string; label: string; options?: Option[]; optional: boolean }[] = [];
  const add = (key: string, label: string, options?: Option[], optional = false) =>
    fields.push({ key, label, options, optional });
  const choices = (...values: string[]) => values.map((id) => ({ id, label: id }));
  const people = view.members.map((m) => ({ id: m.id, label: m.display_name }));
  const date = () => add('date', 'Date (YYYY-MM-DD)');
  const security = () => add('instrument', 'Instrument', view.instruments);
  const target = () => add('holding', 'Holding', d?.holdings ?? []);
  const shares = () => {
    for (const p of people)
      add('share_' + p.id, p.label + ' · share % (total 100)', undefined, true);
  };
  const active =
    d?.transactions
      .filter((e) => e.active && !e.type.startsWith('transfer'))
      .map((x) => ({ id: x.id, label: x.title })) ?? [];
  switch (op) {
    case 'account':
      add('name', 'Account name');
      date();
      shares();
      break;
    case 'listing':
    case 'relist':
      if (op === 'listing') {
        add('name', 'Company or fund');
        add('kind', 'Type', choices('equity', 'etf'));
      } else security();
      add('isin', 'ISIN');
      add('nse', 'NSE symbol', undefined, true);
      add('bse', 'BSE symbol or code', undefined, true);
      date();
      break;
    case 'quote':
      security();
      date();
      add('price', 'Family-visible price ₹');
      break;
    case 'valuation':
      target();
      date();
      add('price', 'Private unit price ₹');
      add('total', 'Statement or override total ₹');
      add('source', 'Source', choices('manual_override', 'statement'));
      break;
    case 'manage':
      add('name', 'Name');
      add('privacy', 'Privacy', choices('private', 'shared', 'family', 'admin_only'));
      add('manager', 'Change manager', people, true);
      break;
    case 'archive':
      add('confirm', 'Type ARCHIVE to preserve history and end sharing');
      break;
    case 'owners':
      shares();
      break;
    case 'benefits':
      target();
      shares();
      break;
    case 'grant':
      add('member', 'Member (shared accounts only)', people);
      add('access', 'Access', choices('view', 'edit'));
      break;
    case 'revoke':
      add('grant', 'Existing permission', d?.grants ?? []);
      break;
    case 'transfer':
    case 'undoTransfer':
      add(
        'to',
        'Destination',
        view.accounts
          .filter((x) => x.id !== d?.account.id)
          .map((x) => ({ id: x.id, label: x.name })),
      );
      if (op === 'transfer') {
        security();
        date();
        add('quantity', 'Units');
        add('reference', 'Unique transfer request ID');
      } else
        add(
          'out',
          'Transfer out',
          d?.transactions
            .filter((x) => x.active && x.type === 'transfer_out')
            .map((x) => ({ id: x.id, label: x.title })) ?? [],
        );
      break;
    case 'reversal':
      add('correct', 'Active event', active);
      break;
    default:
      date();
      add('reference', 'Execution reference (unique per account, up to 114 characters)');
      add('correct', 'Replace an active event (optional)', active, true);
      if (op !== 'deposit' && op !== 'withdrawal') security();
      if (op === 'split' || op === 'bonus') {
        add('numerator', op === 'bonus' ? 'Additional units' : 'New units');
        add('denominator', 'Per existing units');
        break;
      }
      if (['opening_position', 'buy', 'sell', 'rights'].includes(op)) add('quantity', 'Units');
      add(
        'amount',
        op === 'opening_position' ? 'Total basis ₹ (blank if unknown)' : 'Gross amount ₹',
        undefined,
        op === 'opening_position',
      );
      if (op === 'opening_position') add('acquired', 'Original date (YYYY-MM-DD)', undefined, true);
      if (op === 'dividend') {
        add('withholding', 'Withheld ₹');
        add('deductions', 'Other deductions ₹');
        add(
          'reinvestedUnits',
          'Units if all net income was reinvested in this holding (blank for cash)',
          undefined,
          true,
        );
      }
      if (['buy', 'sell', 'rights'].includes(op)) {
        add('price', 'Execution price ₹');
        add('settlement', 'Settlement date (optional)', undefined, true);
        for (const name of chargeNames) add(name, name + ' ₹', undefined, true);
      }
  }
  return fields;
}

export function availableOperations(view: EquityView) {
  return (Object.keys(operations) as Operation[]).filter(
    (op) => view.detail || ['account', 'listing', 'relist', 'quote'].includes(op),
  );
}
export class EquitySaveError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
  ) {
    super(message);
  }
}
export function equityFailure(error: unknown) {
  if (error instanceof EquitySaveError) return error;
  return new EquitySaveError(
    'Save outcome unknown. Refresh and verify the account before submitting again.',
    true,
  );
}
export async function submitEquity(c: Client, view: EquityView, op: Operation, input: Inputs) {
  if (!availableOperations(view).includes(op)) throw new EquitySaveError('Select an account');
  const v: Inputs = {};
  for (const field of equityFields(view, op)) {
    const value = field.key === 'reference' ? input[field.key] : input[field.key]?.trim();
    if (!value && field.optional) continue;
    if (!value || (field.options && !field.options.some((o) => o.id === value)))
      throw new EquitySaveError('Check the required selection or value for ' + field.label + '.');
    v[field.key] = value;
  }
  const a = view.detail?.account.id ?? '',
    f = view.family;
  const shares = view.members.flatMap((m) => {
    const share = v['share_' + m.id];
    return share ? [{ member: m.id, share }] : [];
  });
  const checked = async (result: PromiseLike<{ error: unknown }>) => {
    const { error, status } = (await result) as { error: unknown; status?: number };
    if (!error) return;
    const code = (error as { code?: string }).code;
    if (status === 401 || code === 'PGRST301')
      throw new EquitySaveError('Session verification required. Sign in and verify again.');
    if (code === '42501' || status === 403)
      throw new EquitySaveError('Access denied. Refresh the account and check your permissions.');
    if (code === '23505')
      throw new EquitySaveError('Record already exists. Refresh and check history.');
    if (status === 0 || !code || status === 502 || status === 503 || status === 504)
      throw equityFailure(null);
    throw new EquitySaveError(
      'The database rejected this change. Check dates, amounts and account rules.',
    );
  };
  if (
    !v.correct &&
    v.reference &&
    op !== 'transfer' &&
    view.detail?.transactions.some((t) => !t.active && t.reference === v.reference)
  )
    throw new EquitySaveError('Historical reference reserved');
  if (v.reference && v.reference.length > (op === 'transfer' ? 111 : 114))
    throw new EquitySaveError('Reference too long');
  const key = v.correct ? 'correct-' + v.correct : 'entry-' + v.reference;
  switch (op) {
    case 'account':
      return checked(
        c.rpc('create_investment_account', {
          p_family_id: f,
          p_kind: 'demat',
          p_currency: 'INR',
          p_name: v.name!,
          p_opened_on: v.date!,
          p_shares: shares,
        }),
      );
    case 'listing':
    case 'relist':
      return checked(
        c.rpc('save_indian_listing', {
          p_family: f,
          p_name: v.name ?? '',
          p_kind: v.kind ?? view.instruments.find((x) => x.id === v.instrument)!.kind,
          p_isin: v.isin!,
          p_from: v.date!,
          p_nse: v.nse,
          p_bse: v.bse,
          p_instrument: v.instrument,
        }),
      );
    case 'quote':
      return checked(
        c.rpc('add_family_quote', {
          p_family: f,
          p_instrument: v.instrument!,
          p_date: v.date!,
          p_value: v.price!,
        }),
      );
    case 'valuation':
      return checked(
        c.rpc('value_investment_account', {
          p_account: a,
          p_holding: v.holding!,
          p_date: v.date!,
          p_total: v.total!,
          p_source: v.source === 'statement' ? 'statement' : 'manual_override',
          p_price: v.price!,
        }),
      );
    case 'archive':
      if (v.confirm !== 'ARCHIVE') throw new EquitySaveError('Confirmation required');
      return checked(c.rpc('manage_investment_account', { p_account: a, p_archive: true }));
    case 'manage':
      return checked(
        c.rpc('manage_investment_account', {
          p_account: a,
          p_name: v.name!,
          p_manager: v.manager,
          p_privacy: v.privacy as RecordPrivacy,
        }),
      );
    case 'owners':
    case 'benefits':
      return checked(
        c.rpc('set_investment_owners', { p_account: a, p_shares: shares, p_holding: v.holding }),
      );
    case 'grant':
      return checked(
        c.rpc('grant_record_access', {
          p_record_type: 'investment',
          p_record_id: a,
          p_grantee_member_id: v.member!,
          p_access_level: v.access === 'edit' ? 'edit' : 'view',
        }),
      );
    case 'revoke':
      return checked(c.rpc('revoke_record_access', { p_grant_id: v.grant! }));
    case 'transfer':
      return checked(
        c.rpc('transfer_investment', {
          p_from: a,
          p_to: v.to!,
          p_instrument: v.instrument!,
          p_date: v.date!,
          p_quantity: v.quantity!,
          p_key: 'transfer-' + v.reference,
        }),
      );
    case 'undoTransfer':
      return checked(
        c.rpc('reverse_investment_transfer', {
          p_from: a,
          p_to: v.to!,
          p_out: v.out!,
          p_key: 'undo-' + v.out,
        }),
      );
    default: {
      const { correct, ...body } = v;
      const charges: Inputs = {};
      for (const k of chargeNames) {
        if (body[k]) charges[k] = body[k]!;
        delete body[k];
      }
      const trade = ['buy', 'sell', 'rights'].includes(op);
      const event = {
        type: op,
        ...body,
        ...(trade ? { charges, delivery: true } : {}),
      } as InvestmentPosting;
      return checked(
        c.rpc('post_investment_event', {
          p_account: a,
          p_key: key,
          p_event: event,
          p_correct: correct,
        }),
      );
    }
  }
}
