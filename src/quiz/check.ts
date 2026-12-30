/**
 * Answer checking (plan step Q1). A tap is checked against the slice the
 * echo image shows (S1/B3 regions, `pickRegion`), so what counts as the left
 * ventricle is exactly what is painted and labelled as it.
 */
import { DEFAULT_SECTOR, isInSector, type PlanePoint, type SectorSettings } from '../core';
import { pickRegion, type Slice, type SliceRegion } from '../slice/geometry';
import type { ViewId } from '../views';
import type { QuizData, QuizStructure } from './data';
import type { NameQuestion, Question, TapQuestion, ViewQuestion } from './questions';

/**
 * How close (mm, in the image plane) a tap may land to the target and still
 * count. Thin leaflets are hard to hit with a finger; a chamber is not, and a
 * tap beside it is on some other structure. So a structure narrower than
 * `EASY_TARGET_MM` is widened to that size, by at most `MAX_TAP_TOLERANCE_MM`
 * on each side, and a wider one gets no tolerance.
 */
export const MAX_TAP_TOLERANCE_MM = 3;
export const EASY_TARGET_MM = 8;

/** Tolerance (mm) for a target whose visible part is `widthMm` wide. */
export function tapToleranceMm(widthMm: number): number {
  return Math.min(MAX_TAP_TOLERANCE_MM, Math.max(0, (EASY_TARGET_MM - widthMm) / 2));
}

export interface AnswerResult {
  readonly correct: boolean;
  /** The right answer: a part id (`tap`, `name`) or a view id (`view`). */
  readonly expectedId: string;
  /** What the answer picked: a part id, a view id, or `undefined` for a tap on nothing (outside the sector, or on no structure). */
  readonly givenId: string | undefined;
  /** Display name of the right answer. */
  readonly expectedLabel: string;
  /** Display name of the given answer, if it names something. */
  readonly givenLabel: string | undefined;
}

export interface TapOptions {
  readonly sector?: SectorSettings;
  /** Default: fitted to the target's visible width (`tapToleranceMm`). */
  readonly toleranceMm?: number;
}

/** Offsets sampled around a tap: the centre, then two rings. */
function tapSamples(r: number): PlanePoint[] {
  const out: PlanePoint[] = [{ lateral: 0, depth: 0 }];
  if (r <= 0) return out;
  for (const k of [0.5, 1]) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 2 * Math.PI;
      out.push({ lateral: k * r * Math.cos(a), depth: k * r * Math.sin(a) });
    }
  }
  return out;
}

/**
 * Check a tap at `point` (image-plane mm) on the question's slice. Correct
 * when the target is the topmost structure at the point or within the
 * tolerance of it, inside the sector. `givenId` is the structure under the
 * point itself (what the user sees they hit), or the target if only the
 * tolerance ring found it.
 */
export function checkTap(data: QuizData, q: TapQuestion, slice: Slice, point: PlanePoint, options: TapOptions = {}): AnswerResult {
  const sector = options.sector ?? DEFAULT_SECTOR;
  const at = (p: PlanePoint) => (isInSector(p, sector) ? pickRegion(slice, p)?.partId : undefined);
  const under = at(point);
  const tolerance = (): number => options.toleranceMm ?? tapToleranceMm(visibleWidthMm(slice, q.target.id, sector));
  const hit =
    under === q.target.id ||
    tapSamples(tolerance()).some((o) => at({ lateral: point.lateral + o.lateral, depth: point.depth + o.depth }) === q.target.id);
  const givenId = hit ? q.target.id : under;
  return result(hit, q.target, givenId, givenId === undefined ? undefined : labelOf(data, slice, givenId));
}

/** Check a chosen structure id for a `name` question. */
export function checkName(q: NameQuestion, chosenId: string): AnswerResult {
  const chosen = q.choices.find((c) => c.id === chosenId);
  return result(chosenId === q.target.id, q.target, chosenId, chosen?.label);
}

/** Check a chosen view id for a `view` question. */
export function checkView(q: ViewQuestion, chosenId: ViewId): AnswerResult {
  const right = q.choices.find((c) => c.id === q.viewId)!;
  const chosen = q.choices.find((c) => c.id === chosenId);
  return {
    correct: chosenId === q.viewId,
    expectedId: q.viewId,
    givenId: chosenId,
    expectedLabel: right.name,
    givenLabel: chosen?.name,
  };
}

/** An answer to any question: a tap (point + the slice shown) or a chosen id. */
export type Answer =
  | { readonly tap: PlanePoint; readonly slice: Slice; readonly options?: TapOptions }
  | { readonly choice: string };

export function checkAnswer(data: QuizData, q: Question, answer: Answer): AnswerResult {
  if (q.kind === 'tap') {
    if (!('tap' in answer)) throw new Error('quiz: a tap question needs a tap');
    return checkTap(data, q, answer.slice, answer.tap, answer.options);
  }
  if (!('choice' in answer)) throw new Error(`quiz: a ${q.kind} question needs a choice`);
  return q.kind === 'name' ? checkName(q, answer.choice) : checkView(q, answer.choice as ViewId);
}

function labelOf(data: QuizData, slice: Slice, id: string): string | undefined {
  return data.structures.get(id)?.label ?? slice.regions.find((r) => r.partId === id)?.label;
}

function result(correct: boolean, target: QuizStructure, givenId: string | undefined, givenLabel: string | undefined): AnswerResult {
  return { correct, expectedId: target.id, givenId, expectedLabel: target.label, givenLabel };
}

function bounds(region: SliceRegion): { l0: number; l1: number; d0: number; d1: number } {
  let l0 = Infinity, l1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  for (const poly of region.polygons) for (const q of poly.outer) {
    l0 = Math.min(l0, q.lateral); l1 = Math.max(l1, q.lateral);
    d0 = Math.min(d0, q.depth); d1 = Math.max(d1, q.depth);
  }
  return { l0, l1, d0, d1 };
}

/**
 * Typical width (mm) of what is visible of a part: twice its area over its
 * outline, so the thickness of a leaflet or a wall, and about the radius of a
 * round chamber. Measured on a grid of topmost points in the sector, because
 * a wall's polygon also covers the cavity painted over it. 0 if not visible.
 */
export function visibleWidthMm(slice: Slice, partId: string, sector: SectorSettings = DEFAULT_SECTOR, stepMm = 1): number {
  const region = slice.regions.find((r) => r.partId === partId);
  if (!region) return 0;
  const { l0, l1, d0, d1 } = bounds(region);
  const cols = Math.ceil((l1 - l0) / stepMm);
  let cells = 0;
  let edges = 0; // cell sides between the part and anything else
  let above = new Array<boolean>(cols).fill(false);
  for (let d = d0 + stepMm / 2; d < d1 + stepMm; d += stepMm) {
    const row: boolean[] = [];
    let left = false;
    for (let i = 0; i < cols; i++) {
      const p = { lateral: l0 + (i + 0.5) * stepMm, depth: d };
      const on = isInSector(p, sector) && pickRegion(slice, p)?.partId === partId;
      if (on) cells++;
      if (on !== left) edges++;
      if (on !== above[i]) edges++;
      left = on;
      row.push(on);
    }
    if (left) edges++;
    above = row;
  }
  // stair steps overstate an outline's length by 4/pi, averaged over its directions
  return edges === 0 ? 0 : (2 * cells * stepMm) / (edges * (Math.PI / 4));
}

/**
 * A point (image-plane mm, inside the sector) where the part is the topmost
 * structure: its label anchor if that works, else the first grid point that
 * does, scanning from the probe outwards. `undefined` if the part is not
 * visible anywhere in the sector. For "show me" feedback and for tests.
 */
export function pointOnPart(slice: Slice, partId: string, sector: SectorSettings = DEFAULT_SECTOR, stepMm = 1): PlanePoint | undefined {
  const region = slice.regions.find((r) => r.partId === partId);
  if (!region) return undefined;
  const top = (p: PlanePoint) => isInSector(p, sector) && pickRegion(slice, p)?.partId === partId;
  if (top(region.anchor)) return region.anchor;
  // prefer the point deepest inside the visible area: count visible neighbours on a 3x3 ring
  let best: PlanePoint | undefined;
  let bestScore = -1;
  const { l0, l1, d0, d1 } = bounds(region);
  for (let d = Math.max(stepMm / 2, d0); d <= Math.min(d1, sector.depthMm); d += stepMm) {
    for (let l = l0; l <= l1; l += stepMm) {
      const p = { lateral: l, depth: d };
      if (!top(p)) continue;
      let score = 0;
      for (const o of tapSamples(MAX_TAP_TOLERANCE_MM)) if (top({ lateral: l + o.lateral, depth: d + o.depth })) score++;
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
  }
  return best;
}
