import { expect, test } from '@playwright/test';

test.describe('Geo Quiz E2E (mobile landscape 844×390 & portrait 390×844)', () => {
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

    const svg = page.getByTestId('world-map-svg');

    for (let i = 0; i < 12; i++) {
      await expect(page.getByTestId('game-progress')).toContainText(`${i + 1}`);
      const box = await svg.boundingBox();
      expect(box).not.toBeNull();

      // Тапаем по карте
      await page.mouse.click(
        (box?.x ?? 100) + (box?.width ?? 600) * (0.3 + (i % 5) * 0.1),
        (box?.y ?? 50) + (box?.height ?? 300) * (0.35 + (i % 3) * 0.12),
      );

      // Появляется плашка результата вопроса и маркеры на карте
      await expect(page.getByTestId('question-feedback')).toBeVisible();
      await expect(svg.locator('[data-marker="tap"]')).toHaveCount(1);
      await expect(svg.locator('[data-marker="target"]')).toHaveCount(1);

      // Проверяем инварианты после каждого вопроса
      const inv = await page.evaluate(() => window.__geo?.invariants());
      expect(inv?.ok).toBe(true);

      await page.getByTestId('next-question-btn').click();
    }

    // Открылся экран результатов
    await expect(page.getByTestId('screen-result')).toBeVisible();
    await expect(page.getByTestId('result-total-score')).toBeVisible();
    await expect(page.getByTestId('result-avg-distance')).toBeVisible();

    // Проверяем шаринг
    await page.getByTestId('btn-share').click();
    await expect(page.getByTestId('share-copied-toast')).toBeVisible();

    // Возвращаемся в меню и открываем таблицу лидеров
    await page.getByTestId('btn-back-menu').click();
    await expect(page.getByTestId('screen-menu')).toBeVisible();

    await page.getByTestId('btn-leaderboard').click();
    await expect(page.getByTestId('screen-leaderboard')).toBeVisible();
    await expect(page.getByTestId('leaderboard-table')).toBeVisible();
  });

  test('настройки: смена языка RU/EN, темы, палитры, проекции и сохранение после перезагрузки', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/');

    // Переключаем язык на EN прямо из меню
    await page.getByTestId('lang-toggle').click();
    await expect(page.getByTestId('btn-quick-play')).toContainText('Quick Play');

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
    await expect(page.getByTestId('btn-quick-play')).toContainText('Quick Play');

    const state = await page.evaluate(() => window.__geo?.getState());
    expect(state?.locale).toBe('en');
    expect(state?.theme).toBe('light');
    expect(state?.nickname).toBe('CaptainGeo');
    expect(state?.mapStyle).toEqual({
      palette: 'emerald',
      projection: 'robinson',
    });
  });
});
