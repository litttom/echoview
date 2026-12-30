import { DEFAULT_SECTOR, type PlanePoint } from '../core';
import { pickRegion, pointInRing, type Slice, type SlicePolygon } from '../slice/geometry';

/**
 * Measures the fluid signs on a slice, on what is seen there: the topmost part
 * at each point. The state never enters, so tests can hold the picture
 * against the state's settings.
 */

/** Smallest pericardial depth a case shows, at end-diastole (docs/fusic-reference.md, question 7), mm. */
export const PERICARDIAL_CASE_MM = 10;
/** Smallest pleural depth a case shows, mm. Our own choice: no source gives a size. */
export const PLEURAL_CASE_MM = 10;

/** A measured depth and its two ends, for showing where it was taken. */
export interface Span {
  readonly mm: number;
  readonly from: PlanePoint;
  readonly to: PlanePoint;
}

export type PleuralSide = 'left' | 'right';
const PERICARDIAL = 'pericardial-fluid';
export const pleuralPart = (side: PleuralSide): string => `pleural-fluid-${side}`;

const STEP = 0.5;
const shows = (slice: Slice, id: string): boolean => slice.regions.some((r) => r.partId === id);
const lerp = (a: PlanePoint, b: PlanePoint, k: number): PlanePoint => ({ lateral: a.lateral + (b.lateral - a.lateral) * k, depth: a.depth + (b.depth - a.depth) * k });
const distance = (a: PlanePoint, b: PlanePoint): number => Math.hypot(a.lateral - b.lateral, a.depth - b.depth);
const HALF = DEFAULT_SECTOR.angleDeg / 2;
/** Beams the lung's shadow is worked out for, degrees apart, and how much lung a beam gets through, mm. */
const BEAM_DEG = 0.5;
const LUNG_MM = 2;
const DEEPEST_MM = 240;
const shadows = new WeakMap<Slice, Map<number, number>>();

/** How deep the beam through a point gets before lung has swallowed it, mm: air lets nothing behind it be seen. */
function shadowFrom(slice: Slice, beam: number): number {
  let known = shadows.get(slice);
  if (!known) shadows.set(slice, (known = new Map<number, number>()));
  let from = known.get(beam);
  if (from === undefined) {
    const a = (beam * BEAM_DEG * Math.PI) / 180;
    const lungs = slice.regions.filter((x) => x.partId.startsWith('lung-')).flatMap((x) => x.polygons.map((p) => p.outer));
    let lung = 0;
    let r = lungs.length > 0 ? 0 : DEEPEST_MM;
    while (r < DEEPEST_MM && lung <= LUNG_MM) {
      r += STEP;
      const p = { lateral: r * Math.sin(a), depth: r * Math.cos(a) };
      // the outlines first: far cheaper than asking which part is on top
      if (lungs.some((ring) => pointInRing(p, ring)) && pickRegion(slice, p)?.partId.startsWith('lung-')) lung += STEP;
    }
    from = lung > LUNG_MM ? r : Infinity;
    known.set(beam, from);
  }
  return from;
}

/** The part seen at a point; nothing beside the sector or behind lung, which no image shows. */
function seen(slice: Slice, p: PlanePoint): string | undefined {
  const deg = (Math.atan2(p.lateral, p.depth) * 180) / Math.PI;
  if (p.depth < 0 || Math.abs(deg) > HALF) return undefined;
  const id = pickRegion(slice, p)?.partId;
  return id !== undefined && Math.hypot(p.lateral, p.depth) >= shadowFrom(slice, Math.round(deg / BEAM_DEG)) ? undefined : id;
}
const polygonsOf = (slice: Slice, id: string): readonly SlicePolygon[] => slice.regions.find((r) => r.partId === id)?.polygons ?? [];
const ringsOf = (slice: Slice, id: string): PlanePoint[][] => polygonsOf(slice, id).flatMap((p) => [p.outer, ...p.holes]);

/** Points along a ring, at most 2 mm apart. */
function along(ring: readonly PlanePoint[]): PlanePoint[] {
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const n = Math.max(1, Math.ceil(distance(a, b) / 2));
    return Array.from({ length: n }, (_, k) => lerp(a, b, k / n));
  });
}

function nearestOn(p: PlanePoint, rings: readonly (readonly PlanePoint[])[]): PlanePoint | undefined {
  let best: PlanePoint | undefined;
  let bestMm = Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!;
      const b = r[(i + 1) % r.length]!;
      const l2 = distance(a, b) ** 2;
      const k = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.lateral - a.lateral) * (b.lateral - a.lateral) + (p.depth - a.depth) * (b.depth - a.depth)) / l2));
      const q = lerp(a, b, k);
      const mm = distance(p, q);
      if (mm < bestMm) [best, bestMm] = [q, mm];
    }
  }
  return best;
}

/** The longest stretch of `id` seen on the way from `a` to `b`. */
function longest(slice: Slice, id: string, a: PlanePoint, b: PlanePoint): Span | null {
  const n = Math.max(1, Math.ceil(distance(a, b) / STEP));
  let best: Span | null = null;
  let start = -1;
  for (let i = 0; i <= n + 1; i++) {
    const on = i <= n && seen(slice, lerp(a, b, i / n)) === id;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const from = lerp(a, b, start / n);
      const to = lerp(a, b, (i - 1) / n);
      if (!best || distance(from, to) > best.mm) best = { mm: distance(from, to), from, to };
      start = -1;
    }
  }
  return best;
}
const larger = (a: Span | null, b: Span | null): Span | null => (b && (!a || b.mm > a.mm) ? b : a);

/**
 * Depth of the pericardial fluid: the largest gap between a ventricle's outer
 * surface and the pericardium that fluid fills from one to the other,
 * measured the shortest way across.
 */
export function pericardialDepth(slice: Slice, walls: readonly string[] = ['lv-wall', 'rv-wall']): Span | null {
  if (!shows(slice, PERICARDIAL)) return null;
  const sac = ringsOf(slice, 'pericardium');
  let best: Span | null = null;
  for (const p of walls.flatMap((w) => polygonsOf(slice, w)).flatMap((poly) => along(poly.outer))) {
    const q = nearestOn(p, sac);
    if (!q || distance(p, q) <= (best?.mm ?? 0)) continue;
    const run = longest(slice, PERICARDIAL, p, q);
    // fluid all the way: half a step and the hairline round a cut may go to either side
    if (run && distance(p, run.from) <= 1 && distance(run.to, q) <= 1) best = larger(best, { mm: distance(p, q), from: p, to: q });
  }
  return best;
}

/** The descending aorta's outline in a parasternal long-axis slice: the aorta's cut behind the left atrium. */
export function descendingAorta(slice: Slice): readonly PlanePoint[] | undefined {
  const deepest = (ring: readonly PlanePoint[]): number => Math.max(...ring.map((p) => p.depth));
  const nearest = (ring: readonly PlanePoint[]): number => Math.min(...ring.map((p) => p.depth));
  const heart = Math.max(...['la-wall', 'lv-wall'].flatMap((w) => polygonsOf(slice, w).map((p) => deepest(p.outer))));
  return polygonsOf(slice, 'aorta-wall').map((p) => p.outer).find((ring) => nearest(ring) > heart);
}

/** Fluid along the beams through the descending aorta: between the heart and it, and behind it. */
export function atDescendingAorta(slice: Slice, fluid: string): { readonly inFront: Span | null; readonly behind: Span | null } {
  const ring = shows(slice, fluid) ? descendingAorta(slice) : undefined;
  let inFront: Span | null = null;
  let behind: Span | null = null;
  if (!ring) return { inFront, behind };
  const angles = ring.map((p) => Math.atan2(p.lateral, p.depth));
  const [lo, hi] = [Math.min(...angles), Math.max(...angles)];
  const beam = (a: number, r: number): PlanePoint => ({ lateral: r * Math.sin(a), depth: r * Math.cos(a) });
  const BEAMS = 15;
  for (let k = 0; k < BEAMS; k++) {
    const a = lo + ((hi - lo) * (k + 0.5)) / BEAMS;
    let first = 0;
    let last = 0;
    for (let r = 0; r < 260; r += STEP) {
      if (!pointInRing(beam(a, r), ring)) continue;
      first ||= r;
      last = r;
    }
    if (last === 0) continue;
    inFront = larger(inFront, longest(slice, fluid, beam(a, 0), beam(a, first)));
    behind = larger(behind, longest(slice, fluid, beam(a, last), beam(a, last + 60)));
  }
  return { inFront, behind };
}

/** Pleural fluid lying against the outside of the pericardium, and the wall of the heart it lies beside. */
export interface Beside extends Span {
  readonly wall: string;
}

/** Most tissue between the pericardium and pleural fluid that lies "beside" it, mm. */
const AGAINST_MM = 4;
/** How far into the fluid its thickness is taken, mm. */
const INSIDE_MM = 5;
/** No depth is looked for beyond this, mm. */
const FAR_MM = 60;

/** The largest depth of a side's pleural fluid beside the heart, as the thickness of the layer there. */
export function pleuralBesideHeart(slice: Slice, side: PleuralSide): Beside | null {
  const id = pleuralPart(side);
  if (!shows(slice, id)) return null;
  const walls = ['lv-wall', 'rv-wall', 'la-wall', 'ra-wall'];
  let best: Beside | null = null;
  for (const { outer } of polygonsOf(slice, 'pericardium')) {
    const ring = along(outer);
    ring.forEach((p, i) => {
      // the ring runs counter-clockwise in (lateral, depth): outside is to its right
      const a = ring[(i + ring.length - 2) % ring.length]!;
      const b = ring[(i + 2) % ring.length]!;
      const len = distance(a, b);
      if (len === 0) return;
      const n = { lateral: (b.depth - a.depth) / len, depth: -(b.lateral - a.lateral) / len };
      const to = (from: PlanePoint, angle: number, mm: number): PlanePoint => ({ lateral: from.lateral + mm * Math.cos(angle), depth: from.depth + mm * Math.sin(angle) });
      const out = Math.atan2(n.depth, n.lateral);
      let gap = 0;
      while (gap <= AGAINST_MM && seen(slice, to(p, out, gap)) !== id) gap += STEP;
      if (gap > AGAINST_MM) return;
      // the layer may run away from the heart: its thickness is the shortest line through a point just inside it
      const inside = to(p, out, gap + INSIDE_MM);
      if (seen(slice, inside) !== id) return;
      let across: Span | null = null;
      for (let deg = 0; deg < 180; deg += 10) {
        const angle = (deg * Math.PI) / 180;
        const reach = (way: number): number => {
          let mm = 0;
          while (mm < FAR_MM && seen(slice, to(inside, way, mm + STEP)) === id) mm += STEP;
          return mm;
        };
        const [one, other] = [reach(angle), reach(angle + Math.PI)];
        if (!across || one + other < across.mm) across = { mm: one + other, from: to(inside, angle + Math.PI, other), to: to(inside, angle, one) };
        if (across.mm <= (best?.mm ?? 0)) return;
      }
      if (!across) return;
      const wall = walls
        .map((w) => ({ w, q: nearestOn(p, ringsOf(slice, w)) }))
        .filter((x) => x.q !== undefined)
        .sort((x, y) => distance(p, x.q!) - distance(p, y.q!))[0]?.w;
      if (wall) best = { ...across, wall };
    });
  }
  return best;
}
