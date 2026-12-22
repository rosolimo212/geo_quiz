// Файл создаётся скриптом scripts/build-content.ts — не редактировать вручную.
import type { Target } from '@geo/shared';
import pack_billionaire_birthplaces from '../data/packs/billionaire-birthplaces.json';
import pack_capitals from '../data/packs/capitals.json';
import pack_club_stadiums from '../data/packs/club-stadiums.json';
import pack_europe_landmarks from '../data/packs/europe-landmarks.json';
import pack_historical_battles from '../data/packs/historical-battles.json';

export const generatedPackTargets: Record<string, Target[]> = {
  'billionaire-birthplaces': pack_billionaire_birthplaces as Target[],
  'capitals': pack_capitals as Target[],
  'club-stadiums': pack_club_stadiums as Target[],
  'europe-landmarks': pack_europe_landmarks as Target[],
  'historical-battles': pack_historical_battles as Target[],
};
