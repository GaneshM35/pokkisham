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
  function measure(n) {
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
      if (result.cash.amount !== String(9900 + n / 2 - 1) || result.holdings[0]?.quantity !== '1')
        throw Error('Replay mismatch');
      samples.push([p - t, end - p, (process.memoryUsage().heapUsed - start) / 1048576]);
    }
    console.log(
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
  console.log('events bytes parse_ms replay_ms heap_delta_MiB');
  for (const n of [100, 1000, 10000, 50000]) measure(n);
} finally {
  await server.close();
}
