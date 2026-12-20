# Данные и контент (`@geo/content`)

Пакет `packages/content` отвечает за подготовку, валидацию и экспорт всех игровых данных:
датасета столиц, геометрии карты мира (без границ), конфигураций раундов и словарей локализации.

## 1. Источник столиц (`raw/concap.csv`)

В MVP используется публичный датасет **Kaggle «Country Capitals»** (`packages/content/raw/concap.csv`, лицензия **CC0**).
Формат CSV:

```
CountryName,CapitalName,CapitalLatitude,CapitalLongitude,CountryCode,ContinentName
```

Особенности исходного CSV, которые учитывает пайплайн:
- В исходном файле 245 записей, включая зависимые территории (`Åland Islands`, `Tokelau`, `Saint Martin`), непризнанные образования (`Somaliland`, `Northern Cyprus` с кодом `NULL`) и территории без столиц (`Antarctica`, `Macau`, `Hong Kong` с `N/A`).
- Код Намибии — двухбуквенная строка `"NA"`, которую нельзя интерпретировать как `null` или `NaN`.

## 2. Фильтрация суверенных государств (`un_members.yaml`)

Файл `packages/content/un_members.yaml` содержит allowlist из **195 двухбуквенных кодов ISO 3166-1 alpha-2** (решения D13, D15):
- 193 государства — члена ООН;
- 2 государства-наблюдателя ООН (`VA` — Ватикан, `PS` — Палестина).

Все коды заключены в кавычки (`"NA"`, `"NO"` и т.д.), чтобы исключить приведение к булевым значениям или `null` в любых YAML-парсерах.

## 3. Ручные правки (`overrides.yaml`)

Файл `packages/content/overrides.yaml` позволяет точечно переопределять поля поверх `raw/concap.csv` (или добавлять записи по `countryCode`) без изменения исходного CSV:
- `capitalName` / `capitalNameRu` — название столицы (`en` / `ru`);
- `countryName` / `countryNameRu` — название страны (`en` / `ru`);
- `lat`, `lon` — географические координаты;
- `continent` — континент;
- `tier` — уровень сложности (`1` — самые известные мировые столицы, `2` — региональные столицы, `3` — малые/островные государства).

В частности, через `overrides.yaml` актуализированы столицы Мьянмы (`Naypyidaw`), Танзании (`Dodoma`), Бурунди (`Gitega`), административный центр Палестины (`Ramallah`), координаты атолла Тарава для Кирибати (`KI`), а также современные названия `Eswatini` (`SZ`) и `North Macedonia` (`MK`).

## 4. Геометрия карты мира (`data/land-110m.json`)

Геометрия береговой линии берётся из пакета `world-atlas` (`land-110m.json`, Natural Earth 1:110m, Public Domain).
При сборке копируется **строго только** объект `objects.land` — никаких слоёв стран (`countries`) или государственных границ в пакете нет (ограничение №1 из `AGENTS.md`).

## 5. Пересборка данных

Сгенерированные файлы (`data/capitals.json`, `data/land-110m.json`, `data/rounds.json`) хранятся в репозитории, чтобы запуск игры и тестов не требовал предварительной кодогенерации.

Если вы изменили `overrides.yaml`, `un_members.yaml` или `rounds/*.yaml`, пересоберите данные командой:

```bash
npm run build:content
# или внутри воркспейса:
npm --workspace @geo/content run build
```

После пересборки запустите тесты:

```bash
npx vitest run packages/content
```
