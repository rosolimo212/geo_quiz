import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Детерминированный PRNG для воспроизводимости monkey-кликера
function createRng(seed = 424242) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('monkey clicker stress test @monkey', async ({ page, context }) => {
  const rng = createRng(20261220);
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const invariantViolations: string[] = [];
  const visitedScreens = new Set<string>();
  const actionLog: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.stack || err.message || String(err));
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/');

  const viewports = [
    { width: 844, height: 390 },
    { width: 390, height: 844 },
    { width: 667, height: 375 },
    { width: 1024, height: 600 },
  ];

  const weirdNicknames = [
    '🌍🚀Картограф-9000',
    '<script>alert(1)</script>',
    '   ',
    'A'.repeat(120),
    'Игрок_Тест',
  ];

  const totalSteps = 120;

  for (let step = 0; step < totalSteps; step++) {
    const roll = rng();

    try {
      if (roll < 0.35) {
        // Клик по случайной видимой кнопке с data-testid
        const buttons = page.locator('button:visible');
        const count = await buttons.count();
        if (count > 0) {
          const idx = Math.floor(rng() * count);
          const btn = buttons.nth(idx);
          const testId = (await btn.getAttribute('data-testid')) ?? `btn-${idx}`;
          await btn.click({ timeout: 1500 }).catch(() => {});
          actionLog.push(`step ${step}: click button [${testId}]`);
        }
      } else if (roll < 0.65) {
        // Случайные тапы и двойные тапы по карте (или по координатам экрана)
        const vp = page.viewportSize() ?? { width: 844, height: 390 };
        const x = Math.floor(20 + rng() * (vp.width - 40));
        const y = Math.floor(50 + rng() * (vp.height - 70));
        if (rng() < 0.4) {
          await page.mouse.dblclick(x, y);
          actionLog.push(`step ${step}: dblclick (${x}, ${y})`);
        } else {
          await page.mouse.click(x, y);
          actionLog.push(`step ${step}: click (${x}, ${y})`);
        }
      } else if (roll < 0.78) {
        // Быстрый свайп / перетаскивание мышью
        const vp = page.viewportSize() ?? { width: 844, height: 390 };
        const x1 = Math.floor(40 + rng() * (vp.width - 80));
        const y1 = Math.floor(60 + rng() * (vp.height - 80));
        const x2 = Math.floor(40 + rng() * (vp.width - 80));
        const y2 = Math.floor(60 + rng() * (vp.height - 80));
        await page.mouse.move(x1, y1);
        await page.mouse.down();
        await page.mouse.move(x2, y2, { steps: 3 });
        await page.mouse.up();
        actionLog.push(`step ${step}: swipe (${x1},${y1})->(${x2},${y2})`);
      } else if (roll < 0.88) {
        // Смена ориентации / размера экрана
        const vp = viewports[Math.floor(rng() * viewports.length)]!;
        await page.setViewportSize(vp);
        actionLog.push(`step ${step}: resize ${vp.width}x${vp.height}`);
      } else if (roll < 0.95) {
        // Если на экране настроек есть инпут никнейма — вводим странную строку
        const input = page.getByTestId('settings-nickname-input');
        if ((await input.count()) > 0 && (await input.isVisible())) {
          const nick = weirdNicknames[Math.floor(rng() * weirdNicknames.length)]!;
          await input.fill(nick).catch(() => {});
          actionLog.push(`step ${step}: fill nickname "${nick.slice(0, 20)}"`);
        }
      } else {
        // Кратковременный переход в офлайн и обратно
        await context.setOffline(true);
        await page.mouse.click(200, 200);
        await context.setOffline(false);
        actionLog.push(`step ${step}: toggle offline/online`);
      }
    } catch {
      // Переходы между экранами во время клика могут отменять отдельные действия мыши — это нормально
    }

    // Проверяем состояние и инварианты после каждого шага
    const evalResult = await page.evaluate(() => {
      const state = window.__geo?.getState();
      const inv = window.__geo?.invariants();
      return { state, inv };
    });

    if (evalResult.state?.screen) {
      visitedScreens.add(evalResult.state.screen);
    }

    if (evalResult.inv && !evalResult.inv.ok) {
      for (const v of evalResult.inv.violations) {
        invariantViolations.push(`step ${step} (${evalResult.state?.screen}): ${v}`);
      }
    }
  }

  // Возвращаем стандартный landscape вьюпорт и проверяем инварианты ещё раз
  await page.setViewportSize({ width: 844, height: 390 });
  const finalInv = await page.evaluate(() => window.__geo?.invariants());
  if (finalInv && !finalInv.ok) {
    invariantViolations.push(...finalInv.violations);
  }

  // Сохраняем отчёт в e2e/reports/
  const reportsDir = path.resolve(process.cwd(), 'e2e/reports');
  fs.mkdirSync(reportsDir, { recursive: true });

  const report = {
    timestamp: new Date().toISOString(),
    totalSteps,
    visitedScreens: Array.from(visitedScreens),
    pageErrors,
    consoleErrors,
    invariantViolations,
    sampleActions: actionLog.slice(-25),
  };

  fs.writeFileSync(
    path.join(reportsDir, 'monkey-latest.json'),
    JSON.stringify(report, null, 2),
    'utf-8',
  );

  const mdReport = [
    '# Отчёт Monkey-кликера (e2e/monkey.spec.ts)',
    '',
    `- **Дата прогона:** ${report.timestamp}`,
    `- **Выполнено шагов:** ${report.totalSteps}`,
    `- **Посещённые экраны:** ${report.visitedScreens.join(', ')}`,
    `- **Необработанные исключения (pageerror):** ${report.pageErrors.length}`,
    `- **Ошибки консоли (console.error):** ${report.consoleErrors.length}`,
    `- **Нарушения инвариантов (window.__geo.invariants()):** ${report.invariantViolations.length}`,
    '',
    '## Итог',
    report.pageErrors.length === 0 &&
    report.consoleErrors.length === 0 &&
    report.invariantViolations.length === 0
      ? 'Все проверки пройдены успешно, нарушений не обнаружено.'
      : 'Обнаружены ошибки (см. детали в monkey-latest.json).',
    '',
  ].join('\n');

  fs.writeFileSync(path.join(reportsDir, 'monkey-latest.md'), mdReport, 'utf-8');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(invariantViolations).toEqual([]);
});
