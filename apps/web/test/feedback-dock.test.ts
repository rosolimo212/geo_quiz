// Выбор стороны окна результата: маркеры тапа и цели должны остаться видны (D39).

import { describe, expect, it } from 'vitest';
import {
  chooseFeedbackDock,
  chooseFeedbackPlacement,
  clampFeedbackPosition,
  markerCoveredByPlacement,
} from '../src/feedback-dock.js';

describe('chooseFeedbackDock', () => {
  it('если точки слева — окно справа, если справа — окно слева', () => {
    expect(chooseFeedbackDock({ stageWidth: 844, modalWidth: 380, markerXs: [120, 140] })).toBe('right');
    expect(chooseFeedbackDock({ stageWidth: 844, modalWidth: 380, markerXs: [700, 720] })).toBe('left');
  });
});

describe('chooseFeedbackPlacement', () => {
  it('при близком попадании обе точки остаются вне окна', () => {
    const input = {
      stageWidth: 844,
      stageHeight: 346,
      modalWidth: 380,
      modalHeight: 240,
      markers: [
        { x: 400, y: 170, role: 'tap' as const },
        { x: 412, y: 176, role: 'target' as const },
      ],
    };
    const placement = chooseFeedbackPlacement(input);
    expect(input.markers.every((marker) => !markerCoveredByPlacement(input, placement, marker))).toBe(true);
  });

  it('при длинном промахе зелёная точка цели остаётся видна', () => {
    const input = {
      stageWidth: 844,
      stageHeight: 346,
      modalWidth: 380,
      modalHeight: 240,
      markers: [
        { x: 80, y: 170, role: 'tap' as const },
        { x: 760, y: 180, role: 'target' as const },
      ],
    };
    const placement = chooseFeedbackPlacement(input);
    const target = input.markers[1]!;
    expect(markerCoveredByPlacement(input, placement, target)).toBe(false);
  });
});

describe('clampFeedbackPosition', () => {
  it('не даёт утащить окно за край сцены (D41)', () => {
    expect(
      clampFeedbackPosition({
        left: -40,
        top: 900,
        stageWidth: 844,
        stageHeight: 346,
        modalWidth: 380,
        modalHeight: 240,
        inset: 8,
      }),
    ).toEqual({ left: 8, top: 98 });
  });
});
