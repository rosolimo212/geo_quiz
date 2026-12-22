// Тесты и локальная разработка без установленного Postgres (D6).

import { PGlite } from '@electric-sql/pglite';
import type { Db, QueryResultRow } from './db.js';

class PgliteDb implements Db {
  constructor(private readonly db: PGlite) {}

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const result = await this.db.query<T>(sql, params);
    return result.rows;
  }

  async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }

  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const wrapped: Db = {
        query: async <R extends QueryResultRow = QueryResultRow>(
          sql: string,
          params: unknown[] = [],
        ) => {
          const result = await tx.query<R>(sql, params);
          return result.rows;
        },
        exec: async (sql: string) => {
          await tx.exec(sql);
        },
        transaction: async (inner) => inner(wrapped),
        close: async () => undefined,
      };
      return fn(wrapped);
    });
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}

export async function openPglite(): Promise<Db> {
  const db = new PGlite();
  await db.waitReady;
  return new PgliteDb(db);
}
