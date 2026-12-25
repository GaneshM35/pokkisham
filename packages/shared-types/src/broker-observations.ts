import type { DecimalString, ISODate } from './primitives';

/** Evidence only. No ledger identity, account, authorization or mutation capability. */
export interface ObservationSource {
  readonly broker: string;
  readonly report: string;
  readonly format: string;
  readonly layout: string;
  readonly parserVersion: string;
  readonly sha256: string;
  readonly inputIndex: number;
  readonly line: number;
}

export interface ExecutionObservation {
  readonly symbol: string;
  readonly isin: string | null;
  readonly exchange: string;
  readonly segment: string;
  readonly series: string;
  readonly tradeDate: ISODate;
  readonly executionTime: string;
  readonly tradeId: string;
  readonly orderId: string;
  readonly direction: 'buy' | 'sell';
  readonly quantity: DecimalString;
  readonly price: DecimalString;
  readonly calculatedGross: DecimalString;
  readonly timezone: null;
  readonly product: null;
  readonly auctionMeaning: null;
  readonly currency: null;
  readonly charges: null;
  readonly settlement: null;
  readonly accountBinding: null;
  readonly instrumentId: null;
  readonly identityScope: null;
}

export interface ObservationRow<Fields, Issue> {
  readonly source: ObservationSource;
  readonly raw: Readonly<Fields>;
  readonly outcome: 'observed' | 'review' | 'invalid';
  readonly issues: readonly Issue[];
  readonly observation: ExecutionObservation | null;
}

export type StructuralResult<Row, Reason> =
  | {
      readonly status: 'rejected';
      readonly reason: Reason;
      readonly inputIndex: number;
      readonly line: number | null;
    }
  | { readonly status: 'uncommitted'; readonly rows: readonly Row[] };

export interface StructuralParser<Row, Reason> {
  readonly broker: string;
  readonly report: string;
  readonly format: string;
  readonly layout: string;
  readonly parserVersion: string;
  identifies(input: Uint8Array): boolean;
  parse(inputs: readonly Uint8Array[]): StructuralResult<Row, Reason>;
}
