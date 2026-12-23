import type { CurrencyCode, DecimalString, ISODate, UUID } from './primitives';

export type InvestmentEventType =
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
  kind: 'cash' | 'security' | 'transfer_lot';
  holding: UUID | null;
  quantity: DecimalString | null;
  amount: DecimalString | null;
  price: DecimalString | null;
  acquired: ISODate | null;
}
export interface InvestmentEvent {
  id: UUID;
  type: InvestmentEventType;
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
  | (TradeMetadata & { type: 'deposit' | 'withdrawal'; amount: DecimalString })
  | (TradeMetadata &
      Units & {
        type: 'buy' | 'sell';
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
