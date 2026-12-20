// Браузерно- и серверно-совместимая точка входа пакета @geo/content.
// Экспортирует цели паков (D24), TopoJSON суши без границ, конфиги раундов и словари i18n.

import type { Locale, RoundConfig, Target } from '@geo/shared';
import land110mJson from '../data/land-110m.json';
import roundsJson from '../data/rounds.json';
import enJson from '../i18n/en.json';
import ruJson from '../i18n/ru.json';
import { generatedPackTargets } from './packs.generated.js';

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

export const land110m: LandTopology = land110mJson as unknown as LandTopology;

export const roundConfigs: RoundConfig[] = roundsJson as RoundConfig[];

// Цели каждого пака: ключ — id пака (= RoundConfig.id = configId)
export const packTargets: Readonly<Record<string, Target[]>> = generatedPackTargets;

export const packIds: string[] = roundConfigs.map((c) => c.id);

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

export function getPackTargets(configId: string): Target[] {
  const found = packTargets[configId];
  if (!found) {
    throw new Error(`Unknown pack id: "${configId}"`);
  }
  return found;
}

export function findTarget(configId: string, targetId: string): Target | undefined {
  return packTargets[configId]?.find((t) => t.id === targetId);
}

// Совместимость со старым кодом web: цели пака «Столицы мира»
export const capitals: Target[] = getPackTargets('capitals');

export function getDictionary(locale: Locale): I18nDictionary {
  return i18n[locale] ?? i18n.ru;
}
