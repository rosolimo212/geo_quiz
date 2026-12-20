# TODO — список задач и найденных проблем `geo_quiz`

Здесь фиксируются:
1. Находки monkey-кликера и тестов (`e2e/monkey.spec.ts`).
2. Замечания пользователя после ручного тестирования.
3. Отложенные этапы после MVP.

Правило из `AGENTS.md`: каждая найденная проблема → сначала воспроизводящий автотест → затем исправление → пометка `[x]`.

---

## Открытые задачи (после MVP)

- [ ] **Этап 8**: Русские названия столиц и стран (подтянуть из Natural Earth `populated_places` / `admin_0_countries` или Wikidata и смёрджить по `countryCode`).
- [ ] **Этап 9**: Бэкенд на Fastify + PGlite/pg, SQL-миграции, `HttpGameClient`, серверный пересчёт очков и глобальный лидерборд.
- [ ] **Этап 10**: Деплой на VM (`nginx`, `systemd`, `PG16` порт 5434, схема `geo`).

## Находки кликера и баги

- [x] **[Monkey-кликер #1]**: При открытии страницы в браузере появлялась ошибка `console.error`: `Failed to load resource: the server responded with a status of 404 (Not Found)` из-за отсутствия `favicon` в `apps/web/index.html`. Добавлен встроенный SVG-фавикон (глобус без границ) в `apps/web/index.html`, покрыто проверкой отсутствия `console.error` в `e2e/monkey.spec.ts`.
