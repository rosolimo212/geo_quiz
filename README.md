# Geo Quiz

Быстрая браузерная игра-квиз по географии в духе классических flash-игр 2000–2010-х.
На экране — карта мира **без государственных границ**. Задача: за несколько секунд тапнуть как можно ближе к загаданной столице.

Архитектура, принятые решения и ограничения описаны в [`AGENTS.md`](AGENTS.md).

## Быстрый старт (локально)

Требуется Node.js 22+ (уже настроен в `~/.local/bin/node`).

```bash
# Установка зависимостей
npm install

# Пересборка датасета столиц из raw/concap.csv (опционально — data/capitals.json уже в репозитории)
npm run build:content

# Запуск игры в браузере (Vite dev-сервер)
npm run dev
```

После запуска откройте `http://localhost:5173` в браузере.

## Тесты

```bash
# Все unit- и интеграционные тесты (Vitest: shared, content, web)
npm test

# E2E-тесты (Playwright, мобильный landscape 844×390 + portrait 390×844)
npm run test:e2e

# Monkey-кликер (стресс-тест случайными действиями + проверка инвариантов)
npm run test:monkey
```

## Где редактировать раунды

Конфиги раундов лежат в `packages/content/rounds/*.yaml` (например, `packages/content/rounds/capitals.yaml`).
Ручные правки координат/названий столиц — в `packages/content/overrides.yaml`.

## Лицензия

CC0 1.0 Universal — см. [`LICENSE`](LICENSE).
