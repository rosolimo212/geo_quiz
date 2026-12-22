// Применение SQL-миграций из apps/api/sql. Повторный запуск безопасен.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.js';

function sqlDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../sql'),
    path.resolve(here, '../../sql'),
    path.resolve(process.cwd(), 'apps/api/sql'),
  ];
  const found = candidates.find((dir) => fs.existsSync(dir));
  if (!found) {
    throw new Error('Не найдена папка миграций apps/api/sql');
  }
  return found;
}

export async function migrate(db: Db, options: { createSchema?: boolean } = {}): Promise<void> {
  if (options.createSchema) {
    await db.exec('CREATE SCHEMA IF NOT EXISTS geodarts');
  }
  await db.exec('SET search_path TO geodarts');

  const dir = sqlDir();
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    const applied = await db.query<{ version: string }>(
      'SELECT version FROM schema_migrations WHERE version = $1',
      [version],
    );
    if (applied.length > 0) continue;

    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec('SET search_path TO geodarts');
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [
        version,
      ]);
    });
  }
}
