// @vitest-environment jsdom
// Фавикон должен быть корректным SVG: браузер не показывает битый XML.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('favicon', () => {
  it('index.html ссылается на /favicon.svg', () => {
    const html = fs.readFileSync(path.join(WEB_ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/rel="icon"/);
    expect(html).toMatch(/href="\/favicon\.svg"/);
  });

  it('favicon.svg — корректный XML без управляющих символов', () => {
    const raw = fs.readFileSync(path.join(WEB_ROOT, 'public/favicon.svg'), 'utf8');
    expect(raw).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.tagName.toLowerCase()).toBe('svg');
  });
});
