import type { CurrencyCode, DecimalString, ISODate, UUID } from './primitives';

export type InvestmentEventType =
  | 'dividend'
  | 'split'
  | 'bonus'
  | 'rights'
  | 'deposit'
  | 'withdrawal'
  | 'buy'
  | 'sell'
  | 'opening_position'
  | 'reversal'
  | 'transfer_in'
  | 'transfer_out';
export interface InvestmentLine {
  id: UUID;
  kind: 'income' | 'withholding' | 'cost_adjust' | 'cash' | 'security' | 'transfer_lot';
  holding: UUID | null;
  quantity: DecimalString | null;
  amount: DecimalString | null;
  price: DecimalString | null;
  acquired: ISODate | null;
}
export interface InvestmentEvent {
  id: UUID;
  type: InvestmentEventType;
  reference?: string | null;
  source?: string;
  settlement?: string | null;
  numerator?: string | null;
  denominator?: string | null;
  date: ISODate;
  currency: CurrencyCode;
  reverses: UUID | null;
  replaces: UUID | null;
  costStatus: 'known' | 'partial' | 'unknown' | null;
  lines: InvestmentLine[];
  charges: { kind: string; amount: DecimalString }[];
}
type TradeMetadata = { date: ISODate; settlement?: ISODate; notes?: string; reference?: string };
type Units = { instrument: UUID; quantity: DecimalString; price?: DecimalString };
export type InvestmentPosting =
  | { type: 'reversal' }
  | (TradeMetadata & {
      type: 'split' | 'bonus';
      instrument: UUID;
      reference: string;
      numerator: string;
      denominator: string;
    })
  | (TradeMetadata & {
      type: 'dividend';
      reinvestedUnits?: DecimalString;
      instrument: UUID;
      reference: string;
      amount: DecimalString;
      withholding?: DecimalString;
      deductions?: DecimalString;
    })
  | (TradeMetadata & { type: 'deposit' | 'withdrawal'; amount: DecimalString })
  | (TradeMetadata &
      Units & {
        type: 'buy' | 'sell' | 'rights';
        amount: DecimalString;
        fee?: DecimalString;
        delivery?: true;
        charges?: Partial<
          Record<
            'brokerage' | 'stt' | 'gst' | 'stamp' | 'exchange' | 'sebi' | 'other',
            DecimalString
          >
        >;
      })
  | (TradeMetadata &
      Units & { type: 'opening_position'; acquired?: ISODate; evidence?: string } & (
        | { costStatus?: 'unknown'; amount?: never }
        | { costStatus?: 'known' | 'partial'; amount: DecimalString }
      ));
