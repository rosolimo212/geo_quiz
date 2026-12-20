// Положение окна результата вопроса: слева или справа, чтобы маркеры тапа и цели остались видны (D39).
// Если точки на разных краях карты, сначала оставляем видимой зелёную точку цели.

export type FeedbackDock = 'left' | 'right';
export type FeedbackValign = 'center' | 'top' | 'bottom';
export type MarkerRole = 'tap' | 'target';

export interface MarkerPoint {
  x: number;
  y: number;
  role?: MarkerRole;
}

export interface FeedbackDockInput {
  stageWidth: number;
  stageHeight: number;
  modalWidth: number;
  modalHeight: number;
  markers: readonly MarkerPoint[];
  inset?: number;
}

export interface FeedbackPlacement {
  dock: FeedbackDock;
  valign: FeedbackValign;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function modalRect(
  input: FeedbackDockInput,
  dock: FeedbackDock,
  valign: FeedbackValign,
  inset: number,
): Rect {
  const left = dock === 'left' ? inset : input.stageWidth - inset - input.modalWidth;
  let top = (input.stageHeight - input.modalHeight) / 2;
  if (valign === 'top') top = inset;
  if (valign === 'bottom') top = input.stageHeight - inset - input.modalHeight;
  return {
    left,
    top,
    right: left + input.modalWidth,
    bottom: top + input.modalHeight,
  };
}

function coversMarker(rect: Rect, marker: MarkerPoint, pad: number): boolean {
  return (
    marker.x >= rect.left - pad &&
    marker.x <= rect.right + pad &&
    marker.y >= rect.top - pad &&
    marker.y <= rect.bottom + pad
  );
}

function coverCost(rect: Rect, markers: readonly MarkerPoint[], pad: number): number {
  let cost = 0;
  for (const marker of markers) {
    if (!coversMarker(rect, marker, pad)) continue;
    cost += marker.role === 'target' ? 3 : 1;
  }
  return cost;
}

const CANDIDATES: FeedbackPlacement[] = [
  { dock: 'right', valign: 'center' },
  { dock: 'left', valign: 'center' },
  { dock: 'right', valign: 'top' },
  { dock: 'left', valign: 'top' },
  { dock: 'right', valign: 'bottom' },
  { dock: 'left', valign: 'bottom' },
];

function rectFor(input: FeedbackDockInput, placement: FeedbackPlacement): Rect {
  return modalRect(input, placement.dock, placement.valign, input.inset ?? 8);
}

/** Сначала левый/правый край; зелёную точку цели бережём сильнее красной. */
export function chooseFeedbackPlacement(input: FeedbackDockInput): FeedbackPlacement {
  const pad = 14;
  let best = CANDIDATES[0]!;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const candidate of CANDIDATES) {
    const cost = coverCost(rectFor(input, candidate), input.markers, pad);
    if (cost < bestCost) {
      best = candidate;
      bestCost = cost;
    }
    if (cost === 0) return candidate;
  }
  return best;
}

export function markerCoveredByPlacement(
  input: FeedbackDockInput,
  placement: FeedbackPlacement,
  marker: MarkerPoint,
): boolean {
  return coversMarker(rectFor(input, placement), marker, 0);
}

export interface ClampFeedbackInput {
  left: number;
  top: number;
  stageWidth: number;
  stageHeight: number;
  modalWidth: number;
  modalHeight: number;
  inset?: number;
}

/** Держит перетащенное окно внутри сцены (D41). */
export function clampFeedbackPosition(input: ClampFeedbackInput): { left: number; top: number } {
  const inset = input.inset ?? 8;
  const maxLeft = Math.max(inset, input.stageWidth - inset - input.modalWidth);
  const maxTop = Math.max(inset, input.stageHeight - inset - input.modalHeight);
  return {
    left: Math.min(maxLeft, Math.max(inset, input.left)),
    top: Math.min(maxTop, Math.max(inset, input.top)),
  };
}

/** Совместимость с простым выбором стороны по горизонтали. */
export function chooseFeedbackDock(input: {
  stageWidth: number;
  modalWidth: number;
  markerXs: readonly number[];
  inset?: number;
}): FeedbackDock {
  return chooseFeedbackPlacement({
    stageWidth: input.stageWidth,
    stageHeight: 390,
    modalWidth: input.modalWidth,
    modalHeight: 240,
    markers: input.markerXs.map((x) => ({ x, y: 195 })),
    inset: input.inset,
  }).dock;
}
