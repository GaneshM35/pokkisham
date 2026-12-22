import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { it, expect } from 'vitest';
import { migrationSql, supportSql } from './support/harness';

const migration = readFileSync(
  new URL(
    '../../supabase/migrations/20261224190000_investment_execution_identity.sql',
    import.meta.url,
  ),
  'utf8',
);
const audit = readFileSync(new URL('../hosted/ledger-integrity.sql', import.meta.url), 'utf8');
it.each([false, true])(
  'checks existing claims before upgrade, conflicting history = %s',
  async (conflict) => {
    const pg = await PGlite.create();
    try {
      await pg.exec(supportSql('supabase-shim.sql'));
      const migrations = migrationSql();
      const index = migrations.indexOf(migration);
      expect(index).toBeGreaterThan(0);
      for (const sql of migrations.slice(0, index)) await pg.exec(sql);
      await pg.exec(`
 do $$
 declare u uuid:=gen_random_uuid(); f uuid; a uuid; parent uuid;
 begin
 insert into auth.users(id,email,email_confirmed_at) values(u,'upgrade@example.test',now());
 insert into auth.mfa_factors(user_id,factor_type,status) values(u,'totp','verified');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'aal','aal2','role','authenticated')::text,true);
 f:=public.create_family('Synthetic','Owner');
 a:=public.create_investment_account(f,'Synthetic','demat','INR','2020-01-01',private.current_member_id(f));
 perform public.post_investment_event(a,'first','{"type":"deposit","date":"2020-01-01","amount":"100","reference":"A"}');
 parent:=public.post_investment_event(a,'second','{"type":"deposit","date":"2020-01-01","amount":"50","reference":"B"}');
 parent:=public.post_investment_event(a,'correct','{"type":"deposit","date":"2020-01-01","amount":"60","reference":"B"}',parent);
 perform public.post_investment_event(a,'rename','{"type":"deposit","date":"2020-01-01","amount":"100","reference":"${conflict ? 'A' : 'C'}"}',parent);
 end;
 $$;`);
      const before = (await pg.query('select * from public.investment_events order by seq')).rows;
      if (conflict) {
        expect((await pg.query(audit)).rows[0]).toMatchObject({
          issues: { duplicate_active: 1, ambiguous_claim: 1 },
        });
        await expect(pg.exec(migration)).rejects.toMatchObject({ code: '23505' });
        await pg.exec('rollback');
        expect(
          (await pg.query("select to_regclass('private.investment_execution_claims') as registry"))
            .rows,
        ).toEqual([{ registry: null }]);
      } else {
        expect((await pg.query(audit)).rows[0]).toMatchObject({ failures: 0 });
        await pg.exec(migration);
        const verify = readFileSync(
          new URL('../hosted/execution-claims.sql', import.meta.url),
          'utf8',
        );
        expect((await pg.query(verify)).rows).toEqual([{ claims: 3, failures: 0 }]);
        expect(
          (
            await pg.query(
              'select count(*)::int claims,count(distinct root_event_id)::int roots from private.investment_execution_claims',
            )
          ).rows,
        ).toEqual([{ claims: 3, roots: 2 }]);
      }
      expect((await pg.query('select * from public.investment_events order by seq')).rows).toEqual(
        before,
      );
    } finally {
      await pg.close();
    }
  },
);
