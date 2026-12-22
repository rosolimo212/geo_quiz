// Точка входа API GeoDarts. Слушает 127.0.0.1:8504, БД берёт из DATABASE_URL.

import { buildApp } from './app.js';
import { migrate } from './migrate.js';
import { openPg } from './pg-db.js';
import { openPglite } from './pglite-db.js';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const db = databaseUrl ? openPg(databaseUrl) : await openPglite();
  await migrate(db, { createSchema: !databaseUrl });

  const app = await buildApp(db);
  const port = Number(process.env.PORT ?? 8504);
  const host = process.env.HOST ?? '127.0.0.1';
  await app.listen({ port, host });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
