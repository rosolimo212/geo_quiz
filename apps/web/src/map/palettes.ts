// Цветовые палитры карты для различных тем оформления.

import type { MapPaletteName } from '@geo/shared';

export interface MapPalette {
  name: MapPaletteName;
  oceanFill: string;
  oceanStroke: string;
  graticuleStroke: string;
  landFill: string;
  landStroke: string;
  tapPinColor: string;
  targetPinColor: string;
  lineColor: string;
}

export const MAP_PALETTES: Record<MapPaletteName, MapPalette> = {
  midnight: {
    name: 'midnight',
    oceanFill: '#0b1628',
    oceanStroke: '#1e3354',
    graticuleStroke: 'rgba(110, 155, 220, 0.14)',
    landFill: '#1d3557',
    landStroke: '#457b9d',
    tapPinColor: '#ff595e',
    targetPinColor: '#38b000',
    lineColor: '#ffd166',
  },
  emerald: {
    name: 'emerald',
    oceanFill: '#091f26',
    oceanStroke: '#194552',
    graticuleStroke: 'rgba(116, 198, 157, 0.14)',
    landFill: '#1b4332',
    landStroke: '#52b788',
    tapPinColor: '#ff6b6b',
    targetPinColor: '#70e000',
    lineColor: '#ffe66d',
  },
  amber: {
    name: 'amber',
    oceanFill: '#181410',
    oceanStroke: '#3d3122',
    graticuleStroke: 'rgba(233, 196, 106, 0.14)',
    landFill: '#3b2f20',
    landStroke: '#d4a373',
    tapPinColor: '#ef476f',
    targetPinColor: '#06d6a0',
    lineColor: '#ffd166',
  },
  paper: {
    name: 'paper',
    oceanFill: '#dbe7f0',
    oceanStroke: '#9bb5c9',
    graticuleStroke: 'rgba(60, 90, 115, 0.16)',
    landFill: '#f3efe6',
    landStroke: '#7f7565',
    tapPinColor: '#d90429',
    targetPinColor: '#2b9348',
    lineColor: '#f77f00',
  },
  arctic: {
    name: 'arctic',
    oceanFill: '#0f2027',
    oceanStroke: '#2c5364',
    graticuleStroke: 'rgba(168, 218, 220, 0.16)',
    landFill: '#274c5e',
    landStroke: '#8ecae6',
    tapPinColor: '#ff4d6d',
    targetPinColor: '#52b788',
    lineColor: '#ffb703',
  },
};

export function getMapPalette(name: MapPaletteName): MapPalette {
  return MAP_PALETTES[name] ?? MAP_PALETTES.midnight;
}
