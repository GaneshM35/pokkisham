// Local shape comparison only. No hosted connection, schema changes or credentials.
import { PGlite } from '@electric-sql/pglite';
const pg = await PGlite.create();
try {
  await pg.exec(`create temp table sample(account_id int,trade_date date,seq bigint,ref text);
 create index on sample(account_id,trade_date,seq);`);
  for (const n of [100, 1000, 10000, 50000]) {
    await pg.exec(`truncate sample;
 insert into sample select 1,date '2020-01-01'+(i/50),i,'synthetic-'||i from generate_series(1,${n}) i;
 analyze sample;`);
    for (const limit of ['all', '100']) {
      const sql = `select jsonb_agg(s order by trade_date,seq) as payload from (select * from sample where account_id=1 order by trade_date,seq limit ${limit}) s`;
      const times = [];
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        const result = await pg.query(sql);
        times.push(performance.now() - t);
        if (result.rows[0].payload.length !== (limit === 'all' ? n : 100))
          throw Error('row count mismatch');
      }
      console.warn(n, limit, times.sort((a, b) => a - b)[1].toFixed(2), 'ms');
    }
  }
} finally {
  await pg.close();
}
