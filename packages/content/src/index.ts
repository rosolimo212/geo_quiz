// Браузерно- и серверно-совместимая точка входа пакета @geo/content.
// Экспортирует датасет столиц, TopoJSON суши без границ, конфиги раундов и словари i18n.

import type { Locale, RoundConfig, Target } from '@geo/shared';
import capitalsJson from '../data/capitals.json';
import land110mJson from '../data/land-110m.json';
import roundsJson from '../data/rounds.json';
import enJson from '../i18n/en.json';
import ruJson from '../i18n/ru.json';

export interface LandTopology {
  type: 'Topology';
  objects: {
    land: Record<string, unknown>;
  };
  arcs: number[][][];
  bbox?: number[];
  transform?: {
    scale: [number, number];
    translate: [number, number];
  };
}

export type I18nDictionary = typeof ruJson;

export const capitals: Target[] = capitalsJson as Target[];

export const land110m: LandTopology = land110mJson as unknown as LandTopology;

export const roundConfigs: RoundConfig[] = roundsJson as RoundConfig[];

export const i18n: Record<Locale, I18nDictionary> = {
  ru: ruJson,
  en: enJson,
};

export function getRoundConfig(configId = 'capitals'): RoundConfig {
  const found = roundConfigs.find((c) => c.id === configId);
  if (!found) {
    throw new Error(`Unknown round config id: "${configId}"`);
  }
  return found;
}

export function getDictionary(locale: Locale): I18nDictionary {
  return i18n[locale] ?? i18n.ru;
}
