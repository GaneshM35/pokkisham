import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

const SUPPORT_DIR = import.meta.dirname;
const MIGRATIONS_DIR = join(SUPPORT_DIR, '../../../supabase/migrations');

type Row = Record<string, unknown>;
type Executor = PGlite | Transaction;

export interface Session {
  query<R extends Row = Row>(sql: string, params?: unknown[]): Promise<R[]>;
  /** Calls `public.<fn>` with named arguments and returns all result rows. */
  rpc<R extends Row = Row>(fn: string, args?: Record<string, unknown>): Promise<R[]>;
  /** Calls a scalar `public.<fn>` and returns its single value. */
  rpcValue<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

export interface TestUser {
  id: string;
  email: string;
}

export interface SessionOptions {
  /** Defaults to `aal2`. Pass `aal1` to simulate a password-only session. */
  aal?: 'aal1' | 'aal2';
}

export interface TestDatabase {
  /** Superuser access: bypasses RLS. Use only for setup and for asserting ground truth. */
  root: Session;
  createUser(options?: {
    name?: string;
    confirmed?: boolean;
    email?: string;
    /** Defaults to a verified TOTP factor, matching a protected test session. */
    mfa?: boolean;
  }): Promise<TestUser>;
  /** Runs `fn` as an authenticated user (or anon when `user` is null), inside a transaction. */
  as<T>(
    user: TestUser | null,
    fn: (session: Session) => Promise<T>,
    options?: SessionOptions,
  ): Promise<T>;
  /** Runs `fn` as Supabase's service_role (what Edge Functions use), inside a transaction. */
  asService<T>(fn: (session: Session) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function session(db: Executor): Session {
  const query = async <R extends Row>(sql: string, params: unknown[] = []) =>
    (await db.query<R>(sql, params)).rows;

  const rpc = <R extends Row>(fn: string, args: Record<string, unknown> = {}) => {
    if (!/^[a-z_]+$/.test(fn)) throw new Error(`Invalid function name: ${fn}`);
    const names = Object.keys(args);
    names.forEach((name) => {
      if (!/^p_[a-z0-9_]+$/.test(name)) throw new Error(`Invalid argument name: ${name}`);
    });
    const list = names.map((name, i) => `${name} => $${i + 1}`).join(', ');
    return query<R>(
      `select * from public.${fn}(${list})`,
      names.map((name) => args[name]),
    );
  };

  return {
    query,
    rpc,
    async rpcValue<T>(fn: string, args?: Record<string, unknown>) {
      const [row] = await rpc(fn, args);
      return (row ? Object.values(row)[0] : undefined) as T;
    },
  };
}

export function migrationSql(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
}

export function supportSql(file: string): string {
  return readFileSync(join(SUPPORT_DIR, file), 'utf8');
}

let userCounter = 0;

export async function createTestDatabase(extraSql: string[] = []): Promise<TestDatabase> {
  const pg = await PGlite.create();
  await pg.exec(supportSql('supabase-shim.sql'));
  for (const sql of [...migrationSql(), ...extraSql]) {
    await pg.exec(sql);
  }

  const root = session(pg);

  return {
    root,
    async createUser({ name, confirmed = true, email, mfa = true } = {}) {
      userCounter += 1;
      const address = email ?? `person${userCounter}@example.test`;
      const [row] = await root.query<{ id: string }>(
        `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
         values ($1, case when $2 then now() end, jsonb_build_object('display_name', $3::text))
         returning id`,
        [address, confirmed, name ?? null],
      );
      if (mfa) {
        await root.query(
          `insert into auth.mfa_factors (user_id, friendly_name, factor_type, status)
           values ($1, 'Test authenticator', 'totp', 'verified')`,
          [row!.id],
        );
      }
      return { id: row!.id, email: address };
    },
    as(user, fn, options) {
      return pg.transaction(async (tx) => {
        await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify(
            user
              ? {
                  sub: user.id,
                  role: 'authenticated',
                  email: user.email,
                  aal: options?.aal ?? 'aal2',
                }
              : { role: 'anon' },
          ),
        ]);
        return fn(session(tx));
      });
    },
    asService(fn) {
      return pg.transaction(async (tx) => {
        await tx.exec(`set local role service_role`);
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ role: 'service_role' }),
        ]);
        return fn(session(tx));
      });
    },
    close: () => pg.close(),
  };
}
