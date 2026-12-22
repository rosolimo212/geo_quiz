// Прод: пул соединений node-postgres. DATABASE_URL указывает на PG16 :5434.

import pg from 'pg';
import type { Db, QueryResultRow } from './db.js';

const { Pool } = pg;

class PgDb implements Db {
  constructor(private readonly pool: pg.Pool) {}

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const result = await this.pool.query(sql, params);
    return result.rows as T[];
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const tx: Db = {
      query: async <R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) => {
        const result = await client.query(sql, params);
        return result.rows as R[];
      },
      exec: async (sql: string) => {
        await client.query(sql);
      },
      transaction: async (inner) => inner(tx),
      close: async () => undefined,
    };
    try {
      await client.query('BEGIN');
      const value = await fn(tx);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function openPg(databaseUrl: string): Db {
  const pool = new Pool({ connectionString: databaseUrl });
  return new PgDb(pool);
}
