// Интерфейс БД: один SQL-диалект для pg (прод) и PGlite (тесты, D6).

export interface QueryResultRow {
  [column: string]: unknown;
}

export interface Db {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
