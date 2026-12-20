# AGENTS.md — AI-native саммари проекта `geo_quiz`

Читать **первым** при открытии `/home/roman/python/kotelok/geo_quiz`
(GitHub: `rosolimo212/geo_quiz`). Это единственный источник правды о целях,
принятых решениях, их причинах и ограничениях. Исходное ТЗ — [`task.md`](task.md). Код можно менять
любым агентом; этот файл обновлять после каждого этапа (раздел «Статус») и при каждом новом решении
(раздел «Решения»).

**Workspace:** корень = эта папка. Не вызывать `move_agent_to_root`.
**Коммиты / push** — только по явной просьбе пользователя.
**Язык общения и комментариев в коде** — русский. Имена идентификаторов — английские.
**Пользователь не читает код.** Он играет, тестирует и пишет замечания естественным языком.
Единственное, куда он смотрит руками, — конфиги раундов (`content/rounds/*.yaml`) и этот файл.

---

## 1. Что это

Быстрая браузерная игра-квиз по географии в духе flash-игр 2000–2010-х. На экране небольшая карта мира
**без государственных границ**. Задание: «найди X», 5–15 секунд на ответ. Игрок тапает по карте — чем ближе
к цели и чем быстрее, тем больше очков. Раунд = 12 вопросов подряд (~2–3 минуты), итог — в лидерборд.

Цель — развлечение и «затягивание». Играть сам, дать сыграть всем. Mobile first, горизонтальная ориентация,
без установок.

## 2. Жёсткие ограничения (нарушать нельзя)

1. **На карте никогда нет государственных границ.** Никаких `countries` слоёв, даже выключенных.
   Используем только `land` (береговая линия) и опционально `lakes`/`rivers`. Есть автотест-инвариант.
2. Карта мира **целиком** помещается на экран телефона в landscape (ориентир: 844×390 CSS px, safe-area учтена).
3. Только open-source инструменты и данные с публичной лицензией (Natural Earth — public domain;
   world-atlas — ISC; Wikidata — CC0; Kaggle «Country Capitals» — CC0). Лицензия проекта — **CC0 1.0**
   (`LICENSE` в корне репозитория).
4. Раунды управляются конфигами, а не кодом.
5. Каждая рабочая функциональность покрыта тестами. Каждый найденный баг → сначала тест, потом фикс.
6. Логирование событий — в Postgres (прод). В MVP (локальный запуск) события и лидерборд пишутся в
   localStorage через тот же интерфейс `GameClient` (см. D14); Postgres/PGlite — с этапа «бэкенд» (D6).

## 3. Принятые решения (с причинами)

| # | Решение | Почему |
|---|---------|--------|
| D1 | **TypeScript везде**: фронт + бэк + общий пакет. npm workspaces-монорепо. | Один язык → формула очков, генерация раунда и схемы данных живут в **одном** пакете `packages/shared` и используются и клиентом, и сервером. Нет двойной реализации. Выбор пользователя. |
| D2 | Фронт: **Vite + React 19 + TypeScript**, без UI-китов, CSS-модули/переменные. | Максимальная узнаваемость для любых агентов разного качества; маленькое приложение (5 экранов), тяжёлая инфраструктура не нужна. |
| D3 | Карта: **Natural Earth `land` 110m** (через npm `world-atlas`, TopoJSON) → рендер SVG через **d3-geo**. Проекция настраивается; по умолчанию `naturalEarth1`. | Датасет `land` физически не содержит границ → ограничение №1 выполняется данными, а не фильтрацией. d3-geo даёт `invert` (тап → lon/lat) для любой проекции. 110m достаточно для телефона и весит мало. |
| D4 | Бэкенд: **Node 22 + Fastify**, драйвер `pg`, миграции — чистый SQL в `apps/api/sql/`. | Лёгкий, быстрый, понятный. SQL-миграции читаемы человеком и переносимы. |
| D5 | *(с этапа «бэкенд», после MVP — см. D14)* **Сервер — авторитет по очкам.** Сервер выдаёт раунд (seed + список вопросов), клиент присылает тапы и времена, сервер пересчитывает очки той же функцией из `shared` и пишет в лидерборд. Клиент считает очки локально **только для мгновенного показа**. | Глобальный лидерборд без читерства через подмену чисел. Если API недоступно — клиент генерирует раунд сам, результат помечается «локальный» и в глобальный лидерборд не идёт. |
| D6 | *(с этапа «бэкенд», после MVP)* БД: интерфейс `Db` с двумя реализациями — `pg` (прод, PG16) и **PGlite** (Postgres в WASM; локальная разработка и тесты без установки). Одни и те же SQL-миграции. | Локально нет Docker, кластер PG14 выключен. PGlite даёт настоящий Postgres-диалект в тестах за 0 настроек. |
| D7 | Данные целей: пайплайн `packages/content` ~~скачивает Natural Earth `populated_places` (10m) + `admin_0_countries` (для русских названий стран), фильтрует столицы~~ читает локальный `raw/concap.csv` (см. D15), фильтрует по allowlist `un_members.yaml`, кладёт `capitals.json`. Поверх — ручной файл правок `overrides.yaml`. | ~~Public domain, есть поля `NAME_RU`/`NAME_EN`, координаты.~~ Заменено D15. Ручные правки нужны для спорных/двойных столиц и исправления ошибок. Сгенерированные данные коммитятся, чтобы сборка не зависела от сети. |
| D8 | Двуязычие RU/EN с переключателем; все пользовательские строки — в `content/i18n/{ru,en}.json`. Без хардкода текстов в компонентах. | «Дать сыграть всем». ~~Данные уже двуязычные.~~ В MVP названия целей только EN (D16), интерфейс — RU/EN. |
| D9 | Конфиги раундов — **YAML** + валидация через zod-схему из `shared`. Тест прогоняет все конфиги. | YAML читает человек; zod ловит опечатки до запуска. |
| D10 | Идентичность игрока: ник без регистрации + анонимный `playerId` (UUID в localStorage). | Нулевой порог входа. PvP и аккаунты — потом. |
| D11 | Тесты: **Vitest** (unit, shared/api/web), **Playwright** (e2e в мобильном landscape-вьюпорте) + **monkey-кликер** на Playwright. | Стандарт экосистемы, агенты их знают. |
| D12 | Тёмная тема по умолчанию; палитры карты и проекция — в настройках, хранятся в localStorage. | Из ТЗ. |
| D13 | Спорные территории/столицы: в MVP список целей = члены ООН + наблюдатели (Ватикан, Палестина); Иерусалим/Тайвань и т.п. регулируются через `overrides.yaml`. | Чтобы не решать политику кодом; меняется одним файлом. |
| D14 | **MVP — полностью клиентский, запуск локально** (`npm run dev` → браузер). Бэкенда нет. Лидерборд, лог событий и история раундов — в localStorage за интерфейсом `GameClient` (`createRound / submitAnswers / leaderboard / logEvent`). Реализация `LocalGameClient` в MVP; `HttpGameClient` (D5) — этапом «бэкенд» перед деплоем, без изменения экранов. Очки считает клиент через `shared`. | Уточнение пользователя: MVP = играть у себя в браузере. Контракт клиента фиксируем сейчас, чтобы серверная версия потом подставлялась без переписывания UI. Логика очков/раундов и так в `shared`. |
| D15 | Источник столиц для MVP — **Kaggle «Country Capitals» (`concap.csv`, CC0)**, лежит в репозитории `packages/content/raw/concap.csv`. Поля: `CountryName, CapitalName, CapitalLatitude, CapitalLongitude, CountryCode, ContinentName`. Пайплайн фильтрует по `un_members.yaml` (ISO-коды 193 членов ООН + VA, PS), применяет `overrides.yaml`, пишет `data/capitals.json`. Natural Earth — позже, только как источник RU-названий. | Датасет предоставил пользователь, он уже под рукой и без сети. Содержит зависимые территории (Somaliland, Åland, Tokelau…) → нужен allowlist. Генерация данных не зависит от интернета. |
| D16 | В MVP **названия целей только на английском**: `Target.name = { en: string; ru?: string }`. UI-строки — RU/EN по D8. Если `ru` отсутствует — показываем `en` (fallback в одном месте, `t.targetName(target, locale)`). Русские названия столиц — отдельный этап после MVP (источник: Natural Earth `populated_places` `NAME_RU` или Wikidata, подмешиваются по `CountryCode`). | В `concap.csv` русских имён нет. Не блокируем MVP; контракт допускает дозаполнение без миграции данных. Тест данных требует `en`, `ru` — предупреждение. |
| D17 | Параметры MVP-режима из ТЗ: режим один — `capitals`, **7 с** на вопрос (`timeLimitMs: 7000`), **12 вопросов**, порядок случайный. Ожидаемая длительность ≈ 12 × (7 + ~2 с пауза) ≈ 2 мин. | Из `task.md`, раздел «План на MVP». |

Новые решения добавлять строками D18, D19…, не переписывая старые. Отменённые — зачёркивать, не удалять.

## 4. Формула очков (параметры — в конфиге раунда)

```
d        = haversine(tap, target) в км
distS    = 1,                                   если d <= perfectRadiusKm
         = 1 - ln(1 + (d - perfectRadiusKm)/k) / ln(1 + (zeroRadiusKm - perfectRadiusKm)/k), иначе; clamp [0,1]
timeS    = 1 - (1 - minTimeFactor) * elapsedMs / timeLimitMs   (линейно), clamp [minTimeFactor, 1]
points   = round(maxPoints * distS * timeS);   нет ответа → 0
```

Дефолты MVP: `maxPoints=1000`, `perfectRadiusKm=150` (≈ 2–3 px на телефоне), `zeroRadiusKm=5000`,
`k=300`, `minTimeFactor=0.5`. Golden-векторы в `packages/shared/test/scoring.golden.json` — менять
только осознанно и с записью в раздел «Решения».

## 5. Архитектура и контракты данных

```
geo_quiz/
  AGENTS.md  README.md  TODO.md  task.md  LICENSE
  package.json              # npm workspaces
  packages/shared/          # типы, zod-схемы, scoring, round engine, geo-утилиты, i18n-типы (чистый TS, без I/O)
  packages/content/         # raw/concap.csv, un_members.yaml, overrides.yaml, scripts/ → data/capitals.json;
                            # rounds/*.yaml, i18n/{ru,en}.json
  apps/web/                 # Vite + React: экраны, MapRenderer, GameClient (local | http), telemetry, настройки
  apps/api/                 # ПОСЛЕ MVP. Fastify: /api/rounds, /api/leaderboard, /api/events; sql/; db/ (pg | pglite)
  e2e/                      # Playwright: сценарии + monkey-кликер; reports/ (в .gitignore)
  docs/                     # DATA.md, TESTING.md, CLICKER.md, DEPLOY.md (позже)
  deploy/                   # позже: nginx, systemd
```

Ключевые типы (`packages/shared/src/types.ts`; это контракт, по которому любой модуль заменяем):

- `GeoPoint { lat: number; lon: number }`
- `Target { id; kind: 'capital' | ...; name: {en, ru?}; hint?: {en, ru?}; point: GeoPoint; tier: 1|2|3; countryCode }`
- `RoundConfig` (из YAML): `id, title{ru,en}, source{dataset, filter}, questionCount, timeLimitMs, order: 'random'|'fixed', scoring: ScoringParams, difficulty`
- `RoundPlan { roundId, seed, configId, questions: Question[] }`, `Question { index, targetId, prompt{ru,en}, point, timeLimitMs }`
- `Answer { questionIndex, tap: GeoPoint | null, elapsedMs }`
- `QuestionResult { distanceKm, distScore, timeScore, points }`, `RoundResult { total, results[] }`
- `ScoringParams { maxPoints, perfectRadiusKm, zeroRadiusKm, k, minTimeFactor }`
- `MapStyle { projection: 'naturalEarth1'|'equirectangular'|'robinson'|..., palette: string }`

Интерфейсы модулей (каждый заменяем субагентом по контракту):

- `MapRenderer.render(container, style) → { toGeo(px): GeoPoint; toPx(geo): Px; destroy() }`
- `TargetSource.load(config) → Target[]`
- `RoundEngine.create(config, targets, seed) → RoundPlan`; `RoundEngine.score(plan, answers, params) → RoundResult`
- `Scorer.scoreQuestion(target, answer, params) → QuestionResult`
- `GameClient { createRound(configId) → RoundPlan; submitAnswers(roundId, answers, nickname) → RoundResult;
  leaderboard(filter) → Entry[]; logEvent(event) }` — реализации `LocalGameClient` (MVP, localStorage) и
  `HttpGameClient` (после MVP, с офлайн-фолбэком на local)
- `Db` (pg | pglite) — один SQL-диалект, одни миграции (после MVP)

Экраны web: `Menu → (QuickPlay | ChooseTheme) → Game → Result (шаринг, «Сыграть ещё», «Другой режим»)`,
`Settings`, `Leaderboard` (общий / по теме / по сложности), `PvP` (заглушка, неактивно).

## 6. Политика тестирования

- Unit (Vitest): scoring (golden-векторы + свойства: монотонность по d и t), round engine (детерминизм по seed,
  отсутствие повторов), валидация всех YAML-конфигов, проекции (roundtrip `toPx(toGeo(p)) ≈ p`),
  данные (у каждой цели есть `name.en`, координаты в диапазоне, точка лежит на суше, id и `countryCode`
  уникальны, все коды из `un_members.yaml` нашлись в `concap.csv`; отсутствие `name.ru` — предупреждение).
- Инвариант «без границ»: тест проверяет, что в бандле/коде нет импортов `countries*` из world-atlas и
  что карта собирается только из `land`.
- Инвариант длительности: тест считает ожидаемую длительность раунда из конфига
  (`questionCount × (timeLimitMs + паузы)`) и **подсвечивает**, если > 7 минут (MVP ≈ 2 мин).
- `LocalGameClient` (Vitest + jsdom): раунд → ответы → результат → лидерборд; переживает перезагрузку
  (localStorage), не падает на битых данных в хранилище.
- API (Vitest + PGlite, после MVP): создание раунда, приём ответов, пересчёт очков, лидерборд, защита от мусора.
- E2E (Playwright, вьюпорт 844×390 + 390×844 для проверки подсказки «поверни телефон»): полный раунд,
  настройки, лидерборд, шаринг.
- **Monkey-кликер** (`e2e/monkey.spec.ts`): случайные тапы/свайпы/двойные тапы/resize/back/offline;
  собирает console errors, uncaught exceptions и нарушения инвариантов из `window.__geo.invariants()`;
  отчёт в `e2e/reports/`. Процедура для субагента — `docs/CLICKER.md`. Найденное → `TODO.md` → тест → фикс.

## 7. Рабочий процесс агента

1. Прочитать этот файл и `TODO.md`. Сверить раздел «Статус».
2. Любое новое решение → строка в таблице «Решения» **до** написания кода.
3. Баг от пользователя → воспроизвести тестом → исправить → тест зелёный → запись в `TODO.md` закрыть.
4. После этапа: обновить «Статус», `README.md` (как запустить), при необходимости `docs/`.
5. Не трогать `LICENSE`. Не добавлять зависимости с не-OSS лицензиями и данные без публичной лицензии.
6. Коммиты — только по просьбе.

## 8. Окружение

- Локально: Ubuntu 22.04, Node 22.23.5 (симлинки в `~/.local/bin/{node,npm,npx,corepack}`). Docker нет.
  Postgres 14 установлен, но кластер выключен → MVP без БД (D14); позже для dev/тестов — PGlite (D6).
- Запуск MVP: `npm install && npm run dev` → `http://localhost:5173`. Тесты: `npm test`, e2e: `npm run test:e2e`, кликер: `npm run test:monkey`.
- Прод (позже): VM `45.132.18.2`, Ubuntu 24.04, PG16 на порту **5434** (схема `geo`), nginx + systemd,
  поддомен `*.kotelok.space` (точный домен — решить при деплое). Образец — `../ab_game/deploy/`.

## 9. Статус этапов

| # | Этап | Состояние |
|---|------|-----------|
| 0 | Планирование, AGENTS.md; репозиторий на GitHub, LICENSE (CC0), датасет `concap.csv` | **готово** |
| 1 | Node 22; каркас монорепо; shared-типы, zod-схемы; `content/raw/concap.csv`, `un_members.yaml`, `rounds/capitals.yaml` (7 с × 12) | **готово** |
| 2 | Пайплайн данных: `concap.csv` → `capitals.json` (195 столиц EN, allowlist, overrides) + land TopoJSON из `world-atlas`; тесты данных | **готово** |
| 3 | Scoring + RoundEngine + golden-тесты | **готово** |
| 4 | MapRenderer (d3-geo, SVG, проекции, палитры, инвариант «без границ») | **готово** |
| 5 | Web: экраны Menu/Game/Result/Settings/Leaderboard/PvP-заглушка, i18n (UI RU/EN), тёмная тема, `LocalGameClient` | **готово** |
| 6 | E2E Playwright + monkey-кликер + docs/CLICKER.md + docs/TESTING.md; README «как запустить» | **готово** |
| 7 | **MVP готов**: полировка по замечаниям пользователя, TODO → тесты | **готов к игре** |
| 8 | После MVP: русские названия столиц (Natural Earth / Wikidata) | — |
| 9 | После MVP: бэкенд (Fastify, PGlite/pg, миграции, `HttpGameClient`, серверный пересчёт очков) | — |
| 10 | Деплой (nginx, systemd, PG16) — отдельным этапом по запросу | — |
