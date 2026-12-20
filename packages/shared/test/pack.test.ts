import { describe, expect, it } from 'vitest';
import {
  PackCompileError,
  PackConfigSchema,
  type PackConfigInput,
  type WikidataRow,
  buildPackQuery,
  compilePack,
  tierFromSitelinks,
} from '../src/index.js';

function makePack(patch: Partial<PackConfigInput> = {}) {
  const base: PackConfigInput = {
    id: 'test-pack',
    title: { en: 'Test', ru: 'Тест' },
    description: { en: 'Test pack', ru: 'Тестовый пак' },
    task: { en: 'Find it', ru: 'Найдите' },
    kind: 'landmark',
    round: { questionCount: 2, timeLimitMs: 7000 },
    scoring: { maxPoints: 1000, perfectRadiusKm: 20, zeroRadiusKm: 1500, k: 60, minTimeFactor: 0.5 },
    source: { type: 'wikidata-items', items: [{ qid: 'Q243' }, { qid: 'Q10285' }, { qid: 'Q9188' }] },
    tiers: { by: 'sitelinks', tier1Min: 100, tier2Min: 50 },
  };
  return PackConfigSchema.parse({ ...base, ...patch });
}

function row(qid: string, nameEn: string, sitelinks: number, lat = 48.85, lon = 2.29): WikidataRow {
  return {
    item: qid,
    nameEn,
    nameRu: `${nameEn}-ru`,
    lat: String(lat),
    lon: String(lon),
    countryCode: 'FR',
    countryEn: 'France',
    countryRu: 'Франция',
    sitelinks: String(sitelinks),
  };
}

const rows: WikidataRow[] = [
  row('Q243', 'Eiffel Tower', 150),
  row('Q10285', 'Colosseum', 70, 41.89, 12.49),
  row('Q9188', 'Some Tower', 10),
];

describe('PackConfigSchema', () => {
  it('подставляет значения по умолчанию и требует en+ru в текстах', () => {
    const pack = makePack();
    expect(pack.region).toBe('world');
    expect(pack.difficulty).toBe('normal');
    expect(pack.round.order).toBe('random');
    expect(pack.allowOcean).toBe(false);
    expect(pack.overrides).toEqual({});

    expect(() => makePack({ title: { en: 'Only English' } as never })).toThrow();
  });

  it('ловит опечатки в полях и неверные id/QID', () => {
    expect(() => makePack({ tiers: { by: 'sitelinks', tier1Min: 10, tier2Min: 50 } })).toThrow();
    expect(() => makePack({ id: 'Bad Id' })).toThrow();
    expect(() => makePack({ exclude: [{ qid: 'X1', reason: 'bad qid' }] })).toThrow();
    expect(() => PackConfigSchema.parse({ ...makePack(), unknownField: 1 })).toThrow();
  });

  it('для wikidata-items строит VALUES-запрос по соглашению переменных', () => {
    const q = buildPackQuery(makePack());
    expect(q).toContain('VALUES ?item { wd:Q243 wd:Q10285 wd:Q9188 }');
    expect(q).toContain('?sitelinks');
    const withPlace = buildPackQuery(
      makePack({ source: { type: 'wikidata-items', items: [{ qid: 'Q317521' }], placeProperty: 'P19' } }),
    );
    expect(withPlace).toContain('?item wdt:P19 ?place');
    expect(withPlace).toContain('?placeRu');
  });
});

describe('compilePack', () => {
  it('назначает tier по порогам sitelinks', () => {
    const { targets, config } = compilePack(makePack(), rows);
    const tierOf = (qid: string) => targets.find((t) => t.qid === qid)?.tier;
    expect(tierOf('Q243')).toBe(1);
    expect(tierOf('Q10285')).toBe(2);
    expect(tierOf('Q9188')).toBe(3);
    expect(tierFromSitelinks(100, makePack().tiers)).toBe(1);
    expect(tierFromSitelinks(99, makePack().tiers)).toBe(2);
    expect(targets.map((t) => t.id)).toEqual(['test-pack-q10285', 'test-pack-q243', 'test-pack-q9188']);
    expect(config).toMatchObject({ id: 'test-pack', questionCount: 2, region: 'world', task: { en: 'Find it' } });
  });

  it('ручная правка важнее Wikidata (по QID и по id цели)', () => {
    const pack = makePack({
      overrides: {
        Q9188: { tier: 1, name: { ru: 'Башня' } },
        'test-pack-q243': { point: { lat: 48.8584, lon: 2.2945 }, place: { en: 'Champ de Mars', ru: 'Марсово поле' } },
      },
    });
    const { targets } = compilePack(pack, rows);
    const some = targets.find((t) => t.qid === 'Q9188')!;
    expect(some.tier).toBe(1);
    expect(some.name).toEqual({ en: 'Some Tower', ru: 'Башня' });
    const eiffel = targets.find((t) => t.qid === 'Q243')!;
    expect(eiffel.point).toEqual({ lat: 48.8584, lon: 2.2945 });
    expect(eiffel.place?.ru).toBe('Марсово поле');
  });

  it('exclude убирает объект, а add добавляет ручную цель', () => {
    const pack = makePack({
      exclude: [{ qid: 'Q9188', reason: 'дубль' }],
      add: [
        {
          id: 'test-pack-manual',
          name: { en: 'Manual', ru: 'Ручная' },
          point: { lat: 50, lon: 10 },
          tier: 2,
          countryCode: 'DE',
          countryName: { en: 'Germany', ru: 'Германия' },
          source: 'проверено вручную',
        },
      ],
    });
    const { targets } = compilePack(pack, rows);
    expect(targets.some((t) => t.qid === 'Q9188')).toBe(false);
    const manual = targets.find((t) => t.id === 'test-pack-manual');
    expect(manual).toMatchObject({ kind: 'landmark', tier: 2, countryCode: 'DE' });
  });

  it('дубли строк одного QID схлопываются, а разные QID на один id — ошибка', () => {
    const idsByCountry = { prefix: 'x-', from: 'countryCode' as const };
    const dup = compilePack(makePack({ ids: idsByCountry, exclude: [{ qid: 'Q10285', reason: 'дубль' }, { qid: 'Q9188', reason: 'дубль' }] }), [
      rows[0]!,
      { ...rows[0]!, lat: '48.9' },
    ]);
    expect(dup.targets).toHaveLength(1);
    expect(dup.targets[0]!.id).toBe('x-fr');
    expect(dup.targets[0]!.point.lat).toBe(48.85);

    expect(() => compilePack(makePack({ ids: idsByCountry }), rows)).toThrow(/several Wikidata candidates/);
  });

  it('без русского названия или вне региона пак не собирается', () => {
    const noRu = [{ ...rows[0]!, nameRu: '' }, rows[1]!, rows[2]!];
    expect(() => compilePack(makePack(), noRu)).toThrow(PackCompileError);
    expect(() => compilePack(makePack(), noRu)).toThrow(/name\.ru is missing/);

    const europe = makePack({ region: 'europe' });
    expect(() => compilePack(europe, [...rows, row('Q1', 'Far away', 5, -33.9, 151.2)])).toThrow(
      /outside region "europe"/,
    );
  });

  it('allowOcean: из пака целиком или точечно из overrides/add', () => {
    expect(compilePack(makePack(), rows).allowOceanIds).toEqual([]);
    expect(compilePack(makePack({ allowOcean: true }), rows).allowOceanIds).toHaveLength(3);
    const pointwise = compilePack(makePack({ overrides: { Q243: { allowOcean: true } } }), rows);
    expect(pointwise.allowOceanIds).toEqual(['test-pack-q243']);
  });

  it('при countryHint: false из подсказки убирается страна (D40)', () => {
    const withHints = rows.map((r, i) => ({
      ...r,
      hintEn: i === 0 ? 'Paris, France' : 'France',
      hintRu: i === 0 ? 'Париж, Франция' : 'Франция',
    }));
    const compiled = compilePack(makePack({ countryHint: false }), withHints);
    expect(compiled.targets.find((t) => t.qid === 'Q243')?.hint).toEqual({ en: 'Paris', ru: 'Париж' });
    expect(compiled.targets.find((t) => t.qid === 'Q10285')?.hint).toBeUndefined();
  });

  it('при placeHint: false подсказки города и страны убираются целиком (D45)', () => {
    const withHints = rows.map((r, i) => ({
      ...r,
      hintEn: i === 0 ? 'Paris, France' : 'Rome',
      hintRu: i === 0 ? 'Париж, Франция' : 'Рим',
    }));
    const compiled = compilePack(makePack({ countryHint: false, placeHint: false }), withHints);
    expect(compiled.targets.every((t) => t.hint === undefined)).toBe(true);
    expect(compiled.config.placeHint).toBe(false);
  });

  it('устаревшие overrides/exclude дают предупреждение, а не ошибку', () => {
    const { warnings } = compilePack(
      makePack({ overrides: { Q999: { tier: 1 } }, exclude: [{ qid: 'Q998', reason: 'нет такого' }] }),
      rows,
    );
    expect(warnings.some((w) => w.includes('Q999'))).toBe(true);
    expect(warnings.some((w) => w.includes('Q998'))).toBe(true);
  });
});
