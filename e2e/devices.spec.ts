// Матрица экранов (D32): телефоны, планшеты, нестандартные пропорции и поворот посреди раунда.
// Инварианты геометрии — window.__geo.invariants(): оболочка = окно, карта заполняет сцену,
// нет пустой полосы между строкой вопроса и картой.

import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';

const SHOTS_DIR = 'e2e/reports/devices';

interface DeviceCase {
  name: string;
  width: number;
  height: number;
  // В портрете телефона (короткая сторона < 600) должна быть подсказка «поверните»
  portraitPhone: boolean;
}

const DEVICES: DeviceCase[] = [
  { name: 'pixel-7-landscape', width: 915, height: 412, portraitPhone: false },
  { name: 'galaxy-s9-landscape', width: 846, height: 412, portraitPhone: false },
  { name: 'iphone-se-landscape', width: 667, height: 375, portraitPhone: false },
  { name: 'iphone-15-pro-max-landscape', width: 932, height: 430, portraitPhone: false },
  { name: 'ultrawide-21x9', width: 960, height: 412, portraitPhone: false },
  { name: 'tiny-568x320', width: 568, height: 320, portraitPhone: false },
  { name: 'ipad-mini-landscape', width: 1024, height: 768, portraitPhone: false },
  { name: 'ipad-mini-portrait', width: 768, height: 1024, portraitPhone: false },
  { name: 'galaxy-tab-landscape', width: 1280, height: 800, portraitPhone: false },
  { name: 'foldable-square', width: 884, height: 1104, portraitPhone: false },
  { name: 'desktop-1366', width: 1366, height: 768, portraitPhone: false },
  { name: 'desktop-1920', width: 1920, height: 1080, portraitPhone: false },
  { name: 'pixel-7-portrait', width: 412, height: 915, portraitPhone: true },
];

async function startRound(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('btn-quick-play').click();
  await expect(page.getByTestId('screen-game')).toBeVisible();
  await expect(page.getByTestId('world-map-svg')).toBeVisible();
}

async function assertLayout(page: Page): Promise<string[]> {
  // После поворота баннер снимается кадром позже — ждём, пока карта догонит сцену
  await expect
    .poll(async () => {
      const inv = await page.evaluate(() => window.__geo?.invariants());
      return inv?.ok ? '' : (inv?.violations ?? ['missing']).join('\n');
    })
    .toBe('');
  return [];
}

test.describe('Матрица устройств (D32)', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
  });

  for (const device of DEVICES) {
    test(`${device.name}: карта заполняет экран ${device.width}×${device.height}`, async ({ page }) => {
      await page.setViewportSize({ width: device.width, height: device.height });
      await page.goto('/');
      if (device.portraitPhone) {
        await expect(page.getByTestId('rotate-hint')).toBeVisible();
      } else {
        await expect(page.getByTestId('rotate-hint')).toHaveCount(0);
      }
      await startRound(page);
      await assertLayout(page);
      const point = await page.evaluate(() => window.__geo?.targetClientPoint() ?? null);
      expect(point).not.toBeNull();
      await page.mouse.click(point!.x, point!.y);
      const feedback = page.getByTestId('question-feedback');
      await expect(feedback).toBeVisible();
      const box = await feedback.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(-2);
      expect(box!.y + box!.height).toBeLessThanOrEqual(device.height + 2);
      await expect(page.getByTestId('next-question-btn')).toBeEnabled();
      await page.screenshot({ path: `${SHOTS_DIR}/${device.name}.png` });
    });
  }

  test('поворот посреди раунда: портрет телефона → landscape и обратно', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await startRound(page);
    await expect(page.getByTestId('rotate-hint')).toBeVisible();

    await page.setViewportSize({ width: 915, height: 412 });
    await expect(page.getByTestId('rotate-hint')).toHaveCount(0);
    await expect(page.getByTestId('screen-game')).toBeVisible();
    await assertLayout(page);

    const point = await page.evaluate(() => window.__geo?.targetClientPoint() ?? null);
    expect(point).not.toBeNull();
    await page.mouse.click(point!.x, point!.y);
    await expect(page.getByTestId('question-feedback')).toBeVisible();
    await page.screenshot({ path: `${SHOTS_DIR}/rotate-mid-round.png` });

    await page.setViewportSize({ width: 412, height: 915 });
    await expect(page.getByTestId('rotate-hint')).toBeVisible();
    await expect(page.getByTestId('question-feedback')).toBeVisible();
  });
});
