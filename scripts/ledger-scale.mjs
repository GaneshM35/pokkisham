// Local synthetic diagnostic. No database connection or application credentials.
import { createServer } from 'vite';
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { ws: false, middlewareMode: true, hmr: false, watch: null },
});
try {
  const { replayInvestmentLedger } = await server.ssrLoadModule(
    '/packages/business-logic/src/investments.ts',
  );
  function measure(n, mixed = false) {
    const events = Array.from({ length: n }, (_, i) => {
      const id = String(i),
        buy = i % 2 === 1;
      const line = {
        id,
        holding: null,
        quantity: null,
        amount: i ? (buy ? '-100' : '101') : '10000',
        acquired: null,
        price: null,
        kind: 'cash',
      };
      const lines = [line];
      if (i)
        lines.push({
          ...line,
          kind: 'security',
          holding: 'stock',
          quantity: buy ? '1' : '-1',
          amount: null,
        });
      return {
        id,
        type: i ? (buy ? 'buy' : 'sell') : 'deposit',
        currency: 'INR',
        date: '2024-01-01',
        lines,
        charges: [],
        costStatus: null,
        reverses: null,
        replaces: null,
      };
    });
    let expectedCash = 9900 + n / 2 - 1,
      expectedUnits = 1;
    if (mixed) {
      expectedCash = 10000000;
      expectedUnits = 0;
      events[0].lines[0].amount = String(expectedCash);
      for (let i = 1; i < n; i++) {
        const e = events[i],
          cash = e.lines[0],
          stock = e.lines[1];
        stock.acquired = '2024-01-01';
        const kind = i % 100;
        if (kind === 2) {
          e.type = 'reversal';
          e.reverses = String(i - 1);
          e.lines = [];
        } else if (kind === 4) {
          e.type = 'transfer_in';
          stock.quantity = '2';
          stock.amount = '100';
          e.lines = [stock, { ...stock, kind: 'transfer_lot', id: 'lot' + i }];
          expectedUnits += 2;
        } else if (kind === 5) {
          e.type = 'transfer_out';
          stock.quantity = '-1';
          stock.amount = '50';
          e.lines = [stock, { ...stock, kind: 'transfer_lot', id: 'lot' + i }];
          expectedUnits--;
        } else if (kind % 5 === 0) {
          e.type = 'sell';
          cash.amount = '51';
          stock.quantity = '-1';
          expectedCash += 51;
          expectedUnits--;
        } else {
          e.type = 'buy';
          cash.amount = '-100';
          stock.quantity = '2';
          if (kind === 3) e.replaces = String(i - 2);
          if (kind !== 1 || i === n - 1) {
            expectedCash -= 100;
            expectedUnits += 2;
          }
        }
      }
    }
    const json = JSON.stringify(events);
    const samples = [];
    for (let i = 0; i < 3; i++) {
      global.gc?.();
      const start = process.memoryUsage().heapUsed,
        t = performance.now();
      const parsed = JSON.parse(json),
        p = performance.now();
      const result = replayInvestmentLedger('INR', parsed);
      const end = performance.now();
      if (
        result.cash.amount !== String(expectedCash) ||
        result.holdings[0]?.quantity !== String(expectedUnits)
      )
        throw Error('Replay mismatch');
      samples.push([p - t, end - p, (process.memoryUsage().heapUsed - start) / 1048576]);
    }
    console.warn(
      n,
      Buffer.byteLength(json),
      ...samples[0].map((_, i) =>
        samples
          .map((s) => s[i])
          .sort((a, b) => a - b)[1]
          .toFixed(2),
      ),
    );
  }
  console.warn('events bytes parse_ms replay_ms heap_delta_MiB');
  for (const mixed of [false, true]) {
    console.warn(mixed ? 'Mixed long FIFO' : 'Alternating');
    for (const n of [100, 1000, 10000, 50000]) measure(n, mixed);
  }
} finally {
  await server.close();
}
