import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Скриншоты для ручного просмотра пользователем (каталог в .gitignore)
const SHOTS_DIR = 'e2e/reports/screenshots';

// Скриншот вспомогательный: сбой захвата в headless Chrome не должен ронять проверку
async function shot(page: Page, name: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.screenshot({ path: `${SHOTS_DIR}/${name}.png` });
      return;
    } catch {
      await page.waitForTimeout(300);
    }
  }
}

test.describe('GeoDarts E2E (mobile landscape 844×390 & portrait 390×844)', () => {
  test('меню на английском по умолчанию (D28) с названием GeoDarts, сетка тем с бейджем региона', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');

    await expect(page).toHaveTitle('GeoDarts');
    await expect(page.locator('.menu-title')).toHaveText('GeoDarts');
    await expect(page.getByTestId('btn-quick-play')).toHaveText('Quick Play');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await shot(page, '01-menu');

    await page.getByTestId('btn-choose-theme').click();
    await expect(page.getByTestId('theme-grid')).toBeVisible();
    const cards = page.locator('[data-testid^="round-card-"]');
    expect(await cards.count()).toBeGreaterThanOrEqual(1);
    await expect(page.getByTestId('round-card-capitals')).toHaveAttribute('data-available', 'true');
    await expect(page.getByTestId('round-region-capitals')).toHaveText('World');
    // Неактивные темы (мало целей) нельзя выбрать
    const disabledCount = await page.locator('[data-testid^="round-card-"][data-available="false"]').count();
    expect(await page.locator('[data-testid^="round-card-"]:disabled').count()).toBe(disabledCount);
    await shot(page, '02-themes');

    // Сетка влезает по ширине экрана: горизонтальной прокрутки нет
    const overflowX = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="screen-choose-theme"]')!;
      return el.scrollWidth - el.clientWidth;
    });
    expect(overflowX).toBeLessThanOrEqual(1);

    await page.getByTestId('round-card-capitals').click();
    await page.getByTestId('btn-start-round').click();
    await expect(page.getByTestId('screen-game')).toBeVisible();
    await expect(page.getByTestId('game-task')).not.toBeEmpty();
    await shot(page, '03-game');

    const inv = await page.evaluate(() => window.__geo?.invariants());
    expect(inv).toEqual({ ok: true, violations: [] });
  });

  test('региональная карта (D26) и сетка из 16 тем: подменяем rounds.json в dev-сервере', async ({
    page,
  }) => {
    // Тема столиц переводится в регион europe (европейских столиц хватает на раунд),
    // плюс 15 тем без целей — они должны быть видны, но неактивны
    const original = JSON.parse(
      fs.readFileSync(path.resolve('packages/content/data/rounds.json'), 'utf-8'),
    ) as Array<Record<string, unknown>>;
    const capitalsCfg = original.find((c) => c.id === 'capitals')!;
    const configs = [
      { ...capitalsCfg, region: 'europe' },
      ...Array.from({ length: 15 }, (_, i) => ({
        ...capitalsCfg,
        id: `fake-pack-${i}`,
        title: { en: `Fake theme number ${i + 1}`, ru: `Тестовая тема ${i + 1}` },
        region: i % 2 === 0 ? 'uefa' : 'world',
      })),
    ];
    await page.route('**/packages/content/data/rounds.json*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `export default ${JSON.stringify(configs)};`,
      }),
    );

    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await page.getByTestId('btn-choose-theme').click();
    await expect(page.locator('[data-testid^="round-card-"]')).toHaveCount(16);
    await expect(page.locator('[data-testid^="round-card-"][data-available="false"]')).toHaveCount(15);
    await expect(page.getByTestId('round-region-capitals')).toHaveText('Europe');
    await expect(page.getByTestId('round-region-fake-pack-0')).toHaveText('Wider Europe');
    await expect(page.getByTestId('round-unavailable-fake-pack-1')).toBeVisible();

    // Сетка прокручивается вертикально, кнопка старта остаётся доступной
    await page.getByTestId('round-card-fake-pack-14').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('round-card-fake-pack-14')).toBeInViewport();
    await expect(page.getByTestId('btn-start-round')).toBeInViewport();
    await shot(page, '06-themes-many');

    await page.getByTestId('round-card-capitals').click();
    await page.getByTestId('btn-start-round').click();
    await expect(page.getByTestId('screen-game')).toBeVisible();

    const svg = page.getByTestId('world-map-svg');
    await expect(svg).toHaveAttribute('data-region', 'europe');
    const box = (await svg.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(844 + 2);
    expect(box.y + box.height).toBeLessThanOrEqual(390 + 2);
    expect(box.width).toBeGreaterThan(600);
    await shot(page, '07-europe-game');

    for (let i = 0; i < 12; i++) {
      const state = await page.evaluate(() => window.__geo?.getState());
      expect(state?.region).toBe('europe');
      const inv = await page.evaluate(() => window.__geo?.invariants());
      expect(inv).toEqual({ ok: true, violations: [] });

      await page.mouse.click(box.x + box.width * (0.35 + (i % 4) * 0.1), box.y + box.height * 0.5);
      await expect(page.getByTestId('question-feedback')).toBeVisible();
      // Тап в центре карты Европы — промах не больше пары тысяч км
      const km = Number(
        ((await page.getByTestId('feedback-distance').textContent()) ?? '').replace(/\D/g, ''),
      );
      expect(km).toBeLessThan(5000);
      if (i === 0) await shot(page, '08-europe-feedback');
      await page.getByTestId('next-question-btn').click();
    }

    await expect(page.getByTestId('screen-result')).toBeVisible();
    await expect(page.getByTestId('result-summary-map').locator('svg')).toHaveAttribute(
      'data-region',
      'europe',
    );
    await expect(page.getByTestId('result-summary-map').locator('[data-marker="target"]')).toHaveCount(12);
    await shot(page, '09-europe-result');
  });

  test('показывает подсказку поворота экрана в portrait (390×844) и скрывает в landscape (844×390)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    const rotateHint = page.getByTestId('rotate-hint');
    await expect(rotateHint).toBeVisible();

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(rotateHint).toBeHidden();
  });

  test('карта мира не содержит государственных границ и целиком помещается на экране 844×390', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');

    await page.getByTestId('btn-quick-play').click();
    await expect(page.getByTestId('screen-game')).toBeVisible();

    const svg = page.getByTestId('world-map-svg');
    await expect(svg).toBeVisible();

    const box = await svg.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(844 + 2);
      expect(box.y + box.height).toBeLessThanOrEqual(390 + 2);
      expect(box.width).toBeGreaterThan(400);
      expect(box.height).toBeGreaterThan(200);
    }

    // Проверяем, что в SVG есть слой суши и нет никаких слоёв стран или границ
    await expect(svg.locator('[data-layer="land"]')).toBeVisible();
    await expect(svg.locator('[data-layer*="countr"]')).toHaveCount(0);
    await expect(svg.locator('[data-layer*="border"]')).toHaveCount(0);

    // Проверяем глобальный инвариант window.__geo.invariants()
    const inv = await page.evaluate(() => window.__geo?.invariants());
    expect(inv).toEqual({ ok: true, violations: [] });
  });

  test('полный раунд из 12 вопросов → экран итогов → шаринг → запись в таблицу лидеров', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');

    await page.getByTestId('btn-quick-play').click();
    await expect(page.getByTestId('screen-game')).toBeVisible();
    const configId = await page.evaluate(() => window.__geo?.getState().configId);
    expect(configId).toBeTruthy();

    const svg = page.getByTestId('world-map-svg');

    for (let i = 0; i < 12; i++) {
      await expect(page.getByTestId('game-progress')).toContainText(`${i + 1}`);
      const box = await svg.boundingBox();
      expect(box).not.toBeNull();

      // Тапаем рядом с целью, чтобы на карте были обе точки
      const targetPoint = await page.evaluate(() => window.__geo?.targetClientPoint() ?? null);
      expect(targetPoint).not.toBeNull();
      await page.mouse.click(targetPoint!.x + 18, targetPoint!.y + 10);

      // Появляется центральное окошко результата вопроса (оценка + расстояние + очки) и маркеры на карте
      await expect(page.getByTestId('question-feedback')).toBeVisible();
      await expect(page.getByTestId('feedback-grade')).toBeVisible();
      await expect(page.getByTestId('feedback-distance')).toBeVisible();
      await expect(page.getByTestId('feedback-answer')).toContainText('Answer');
      await expect(page.getByTestId('feedback-facts')).toBeVisible();
      await expect(page.getByTestId('feedback-facts')).toContainText('Country');
      await expect(svg.locator('[data-marker="tap"]')).toHaveCount(1);
      await expect(svg.locator('[data-marker="target"]')).toHaveCount(1);

      // Окно результата не закрывает красную и зелёную точки (D39)
      const feedbackBox = await page.getByTestId('question-feedback').boundingBox();
      const tapBox = await svg.locator('[data-marker="tap"]').boundingBox();
      const targetBox = await svg.locator('[data-marker="target"]').boundingBox();
      expect(feedbackBox).not.toBeNull();
      expect(tapBox).not.toBeNull();
      expect(targetBox).not.toBeNull();
      const overlaps = (
        a: { x: number; y: number; width: number; height: number },
        b: { x: number; y: number; width: number; height: number },
      ) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
      expect(overlaps(feedbackBox!, tapBox!), 'окно закрывает точку тапа').toBe(false);
      expect(overlaps(feedbackBox!, targetBox!), 'окно закрывает точку цели').toBe(false);

      // Проверяем инварианты после каждого вопроса
      const inv = await page.evaluate(() => window.__geo?.invariants());
      expect(inv?.ok).toBe(true);
      if (i === 0) await shot(page, '04-feedback');

      await page.getByTestId('next-question-btn').click();
    }

    // Открылся экран результатов
    await expect(page.getByTestId('screen-result')).toBeVisible();
    await expect(page.getByTestId('result-theme-badge')).toBeVisible();
    await expect(page.getByTestId('result-difficulty-badge')).toBeVisible();
    await expect(page.getByTestId('result-total-score')).toBeVisible();
    await expect(page.getByTestId('result-score-percent')).toContainText('%');
    await expect(page.getByTestId('result-round-grade')).toBeVisible();
    await expect(page.getByTestId('result-avg-distance')).toBeVisible();

    // На обзорной карте итогов отрисованы все 12 целей и 12 тапов
    const summaryMap = page.getByTestId('result-summary-map');
    await expect(summaryMap).toBeVisible();
    await expect(summaryMap.locator('[data-marker="target"]')).toHaveCount(12);
    await expect(summaryMap.locator('[data-marker="tap"]')).toHaveCount(12);

    // Таблица ответов внизу содержит все 12 строк
    await expect(page.getByTestId('result-breakdown').locator('tbody tr')).toHaveCount(12);
    await expect(page.getByTestId('result-answer-0')).not.toBeEmpty();
    await shot(page, '05-result');

    // Проверяем шаринг
    await page.getByTestId('btn-share').click();
    await expect(page.getByTestId('share-copied-toast')).toBeVisible();

    // Возвращаемся в меню и открываем таблицу лидеров
    await page.getByTestId('btn-back-menu').click();
    await expect(page.getByTestId('screen-menu')).toBeVisible();

    await page.getByTestId('btn-leaderboard').click();
    await expect(page.getByTestId('screen-leaderboard')).toBeVisible();
    await expect(page.getByTestId('leaderboard-table')).toBeVisible();
    await expect(page.getByTestId('lb-row-percent-0')).toContainText('%');
    await page.getByTestId(`lb-theme-${configId}`).click();
    await expect(page.getByTestId('leaderboard-table')).toBeVisible();
  });

  test('стадион: в вопросе нет страны (D38)', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');
    await page.getByTestId('btn-choose-theme').click();
    await page.getByTestId('round-card-club-stadiums').click();
    await page.getByTestId('btn-start-round').click();
    await expect(page.getByTestId('screen-game')).toBeVisible();
    await expect(page.getByTestId('game-prompt')).not.toHaveText('');
    await expect(page.getByTestId('game-hint')).toHaveCount(0);
  });

  test('настройки: смена языка EN/RU, темы, палитры, проекции и сохранение после перезагрузки', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');

    // Переключаем язык на RU прямо из меню
    await page.getByTestId('lang-toggle').click();
    await expect(page.getByTestId('btn-quick-play')).toContainText('Быстрая игра');

    // Открываем настройки
    await page.getByTestId('btn-settings').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible();

    // Меняем тему на светлую, палитру на emerald, проекцию на robinson и никнейм
    await page.getByTestId('settings-theme-light').click();
    await page.getByTestId('settings-palette-emerald').click();
    await page.getByTestId('settings-projection-robinson').click();
    await page.getByTestId('settings-nickname-input').fill('CaptainGeo');

    // Перезагружаем страницу и проверяем, что все настройки сохранились
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('btn-quick-play')).toContainText('Быстрая игра');

    const state = await page.evaluate(() => window.__geo?.getState());
    expect(state?.locale).toBe('ru');
    expect(state?.theme).toBe('light');
    expect(state?.nickname).toBe('CaptainGeo');
    expect(state?.mapStyle).toEqual({
      palette: 'emerald',
      projection: 'robinson',
    });
  });
});
