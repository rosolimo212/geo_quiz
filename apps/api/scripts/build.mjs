// Бандл API в один файл для systemd: node apps/api/dist/server.js (D51).
// Внешние пакеты (fastify, pg, pglite) остаются в node_modules.

import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['src/server.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/server.js',
  // Workspace-пакеты (@geo/shared, @geo/content) входят в бандл: Node не исполняет их .ts
  external: ['fastify', 'pg', '@electric-sql/pglite', 'zod'],
  sourcemap: true,
  logLevel: 'info',
});
