import type { PlanePoint } from '../core';
import { pointInPolygon, ringArea, type Slice, type SlicePolygon } from '../slice/geometry';
import type { ViewId } from '../views';
import type { Finding } from './conditions';
import type { Span } from './measure';

/**
 * Measures the signs of the ventricles and the IVC on slices (plan step P3),
 * the way they are measured on an echo image. As in `measure.ts` the state
 * never enters. Two-image measures take the end-diastolic slice first and the
 * end-systolic one second, both of the same view.
 */

/** What a case must reach, and what a heart without the finding stays clear of: docs/fusic-reference.md, section 4. */
export const CRITERIA = Object.freeze({
  /** Largest inner diameter of the LV at end-diastole in PLAX, mm. FUSIC: over 60. */
  lvDilated: Object.freeze({ yes: 65, no: 50 }),
  /** Ejection fraction, and travel of the mitral ring (MAPSE), mm. */
  lvEjection: Object.freeze({ yes: 0.35, no: 0.55 }),
  mapse: Object.freeze({ yes: 8, no: 12.5 }),
  /** Area of the RV over that of the LV at end-diastole in A4C. FUSIC: over 0.6, or over 2/3. */
  rvToLv: Object.freeze({ yes: 0.8, no: 0.55 }),
  /** Travel of the tricuspid ring at the free wall (TAPSE), mm. FUSIC: under 17. */
  tapse: Object.freeze({ yes: 12, no: 18 }),
  /** Low preload needs all of these: an LV that is small and vigorous (LVIDd, mm; ejection fraction), ... */
  lvSmall: Object.freeze({ yes: 40 }),
  lvVigorous: Object.freeze({ yes: 0.7 }),
  /** ... an IVC that is small at end-expiration, mm, and loses this share of it on breathing in, ... */
  ivcSmall: Object.freeze({ yes: 10, no: 15 }),
  ivcCollapse: Object.freeze({ yes: 0.5, no: 0.45 }),
  /** ... and papillary muscles that touch: clear distance of the papillary muscles at end-systole in PSAX, mm. */
  papillaryGap: Object.freeze({ yes: 1, no: 1.5 }),
  /** A D-shaped septum, which only supports a dilated RV: diameter of the LV along the septum over that across it, in PSAX. */
  septumFlat: Object.freeze({ yes: 1.2, no: 1.1 }),
});

const polygonsOf = (slice: Slice, id: string): readonly SlicePolygon[] => slice.regions.find((r) => r.partId === id)?.polygons ?? [];
const areaOf = (p: SlicePolygon): number => Math.abs(ringArea(p.outer)) - p.holes.reduce((a, h) => a + Math.abs(ringArea(h)), 0);
/** The largest piece of a part: a chamber may be cut twice. */
const main = (slice: Slice, id: string): SlicePolygon => {
  const p = [...polygonsOf(slice, id)].sort((a, b) => areaOf(b) - areaOf(a))[0];
  if (!p) throw new Error(`${id} is not in this slice`);
  return p;
};
const along = (p: PlanePoint, d: PlanePoint): number => p.lateral * d.lateral + p.depth * d.depth;
const go = (p: PlanePoint, d: PlanePoint, mm: number): PlanePoint => ({ lateral: p.lateral + d.lateral * mm, depth: p.depth + d.depth * mm });
const across = (d: PlanePoint): PlanePoint => ({ lateral: -d.depth, depth: d.lateral });
const apart = (a: PlanePoint, b: PlanePoint): number => Math.hypot(a.lateral - b.lateral, a.depth - b.depth);

/** Centre of a filled ring, and the direction it is longest in. */
function shapeOf(ring: readonly PlanePoint[]): { readonly centre: PlanePoint; readonly long: PlanePoint } {
  let [a, x, y, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const w = p.lateral * q.depth - q.lateral * p.depth;
    a += w / 2;
    x += (w * (p.lateral + q.lateral)) / 6;
    y += (w * (p.depth + q.depth)) / 6;
    xx += (w * (p.lateral ** 2 + p.lateral * q.lateral + q.lateral ** 2)) / 12;
    yy += (w * (p.depth ** 2 + p.depth * q.depth + q.depth ** 2)) / 12;
    xy += (w * (p.lateral * q.depth + 2 * p.lateral * p.depth + 2 * q.lateral * q.depth + q.lateral * p.depth)) / 24;
  });
  const centre = { lateral: x / a, depth: y / a };
  const angle = Math.atan2(2 * (xy / a - centre.lateral * centre.depth), xx / a - centre.lateral ** 2 - (yy / a - centre.depth ** 2)) / 2;
  return { centre, long: { lateral: Math.cos(angle), depth: Math.sin(angle) } };
}

/** The line through `p` along `d`: where it is inside the ring, from the first crossing to the last. */
function chord(ring: readonly PlanePoint[], p: PlanePoint, d: PlanePoint): Span | null {
  const side = across(d);
  let lo = Infinity;
  let hi = -Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const [sa, sb] = [along(a, side) - along(p, side), along(b, side) - along(p, side)];
    if (sa > 0 === sb > 0) return;
    const at = along(a, d) + ((along(b, d) - along(a, d)) * sa) / (sa - sb) - along(p, d);
    lo = Math.min(lo, at);
    hi = Math.max(hi, at);
  });
  return hi > lo ? { mm: hi - lo, from: go(p, d, lo), to: go(p, d, hi) } : null;
}

/** The LV's long axis in a long-axis or four-chamber slice, pointing to the apex. */
export function lvAxis(slice: Slice): { readonly centre: PlanePoint; readonly toApex: PlanePoint } {
  const { centre, long } = shapeOf(main(slice, 'lv-cavity').outer);
  const atrium = shapeOf(main(slice, 'la-cavity').outer).centre;
  const sign = along(centre, long) > along(atrium, long) ? 1 : -1;
  return { centre, toApex: { lateral: sign * long.lateral, depth: sign * long.depth } };
}

/** Widths of the LV cavity across its long axis, from base to apex, `STEP_MM` apart. */
const STEP_MM = 1;
function widths(slice: Slice): Span[] {
  const { centre, toApex } = lvAxis(slice);
  const ring = main(slice, 'lv-cavity').outer;
  const at = ring.map((p) => along(p, toApex) - along(centre, toApex));
  const [lo, hi] = [Math.min(...at), Math.max(...at)];
  const out: Span[] = [];
  for (let t = lo + STEP_MM / 2; t < hi; t += STEP_MM) {
    const w = chord(ring, go(centre, toApex, t), across(toApex));
    if (w) out.push(w);
  }
  return out;
}

/** The leaflets reach this share of the way from base to apex. */
const BELOW_TIPS = 0.3;
/** Inner diameter of the LV across its long axis, below the tips of the mitral leaflets: LVIDd on an end-diastolic PLAX slice. */
export function lvDiameter(slice: Slice): Span {
  const all = widths(slice);
  return all.slice(Math.round(all.length * BELOW_TIPS)).reduce((a, b) => (b.mm > a.mm ? b : a));
}

/** Ejection fraction from an apical view: volumes by the method of discs, one plane. */
export function ejectionFraction(diastole: Slice, systole: Slice): number {
  const volume = (s: Slice): number => widths(s).reduce((v, w) => v + w.mm ** 2, 0);
  return 1 - volume(systole) / volume(diastole);
}

/** Area of a chamber in a slice, mm². */
export const chamberArea = (slice: Slice, id: string): number => polygonsOf(slice, id).reduce((a, p) => a + areaOf(p), 0);
/** Area of the RV over that of the LV: end-diastole, A4C. */
export const rvToLv = (slice: Slice): number => chamberArea(slice, 'rv-cavity') / chamberArea(slice, 'lv-cavity');

/**
 * Travel of a valve ring's outer hinge point towards the apex, from A4C:
 * MAPSE at the LV's lateral wall, TAPSE at the RV's free wall. The hinge is
 * the corner of the outer leaflet that lies furthest out and towards the
 * atrium: in a wide ventricle the open leaflet bulges out past its hinge.
 */
export function ringTravel(diastole: Slice, systole: Slice, ventricle: 'lv' | 'rv'): Span {
  const { toApex } = lvAxis(diastole);
  const out = across(toApex);
  const leaflet = ventricle === 'lv' ? 'mitral-posterior-leaflet' : 'tricuspid-valve';
  const hinge = (s: Slice): PlanePoint => {
    const middle = (id: string): number => along(shapeOf(main(s, id).outer).centre, out);
    const sign = ventricle === 'lv' ? middle('lv-cavity') - middle('rv-cavity') : middle('rv-cavity') - middle('lv-cavity');
    const corner = (p: PlanePoint): number => sign * along(p, out) - along(p, toApex);
    return polygonsOf(s, leaflet).flatMap((p) => p.outer).reduce((a, p) => (corner(p) > corner(a) ? p : a));
  };
  const [from, to] = [hinge(diastole), hinge(systole)];
  return { mm: along(to, toApex) - along(from, toApex), from, to };
}

/** Mean thickness of the LV's wall away from the septum, from a short-axis slice, mm. */
export function wallThickness(slice: Slice): number {
  const cavity = main(slice, 'lv-cavity').outer;
  const wall = main(slice, 'lv-wall').outer;
  const { centre } = shapeOf(cavity);
  const rv = shapeOf(main(slice, 'rv-cavity').outer).centre;
  const away = Math.atan2(centre.depth - rv.depth, centre.lateral - rv.lateral);
  const reach = (ring: readonly PlanePoint[], d: PlanePoint): number => {
    const c = chord(ring, centre, d);
    return c ? along(c.to, d) - along(centre, d) : 0;
  };
  let sum = 0;
  const N = 13;
  for (let i = 0; i < N; i++) {
    const a = away + ((i / (N - 1) - 0.5) * 2 * Math.PI) / 3;
    const d = { lateral: Math.cos(a), depth: Math.sin(a) };
    sum += reach(wall, d) - reach(cavity, d);
  }
  return sum / N;
}

/** Clear distance between the two papillary muscles in a short-axis slice; 0 = they touch. */
export function papillaryGap(slice: Slice): Span {
  const [a, b] = (['papillary-anterolateral', 'papillary-posteromedial'] as const).map((id) => main(slice, id));
  let best: Span | undefined;
  const look = (from: SlicePolygon, to: SlicePolygon): void => {
    for (const p of from.outer) {
      if (pointInPolygon(p, to)) best = { mm: 0, from: p, to: p };
      to.outer.forEach((q, i) => {
        const r = to.outer[(i + 1) % to.outer.length]!;
        const len2 = apart(q, r) ** 2;
        const k = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.lateral - q.lateral) * (r.lateral - q.lateral) + (p.depth - q.depth) * (r.depth - q.depth)) / len2));
        const n = { lateral: q.lateral + (r.lateral - q.lateral) * k, depth: q.depth + (r.depth - q.depth) * k };
        if (!best || apart(p, n) < best.mm) best = { mm: apart(p, n), from: p, to: n };
      });
    }
  };
  look(a!, b!);
  look(b!, a!);
  return best!;
}

/** The LV's diameter along the septum over that across it, in a short-axis slice: 1 = round, more = D-shaped. */
export function septumFlattening(slice: Slice): number {
  const ring = main(slice, 'lv-cavity').outer;
  const { centre } = shapeOf(ring);
  const rv = shapeOf(main(slice, 'rv-cavity').outer).centre;
  const len = apart(centre, rv);
  const d = { lateral: (rv.lateral - centre.lateral) / len, depth: (rv.depth - centre.depth) / len };
  // the widest line each way, not the one through a centre that moves with the shape
  const widest = (dir: PlanePoint): number => {
    let mm = 0;
    for (let k = -30; k <= 30; k++) mm = Math.max(mm, chord(ring, go(centre, across(dir), k), dir)?.mm ?? 0);
    return mm;
  };
  return widest(across(d)) / widest(d);
}

/** Where the IVC is measured: this far from the right atrium, mm. */
const IVC_AT_MM: readonly [number, number] = [18, 20];
/** The inner diameter of the IVC near the right atrium, square to the vessel, from the IVC view. */
export function ivcDiameter(slice: Slice): Span {
  const lumen = main(slice, 'ivc-lumen');
  const atrium = polygonsOf(slice, 'ra-cavity').flatMap((p) => p.outer);
  if (atrium.length === 0) throw new Error('ra-cavity is not in this slice');
  const xs = lumen.outer.map((p) => p.lateral);
  const ys = lumen.outer.map((p) => p.depth);
  let best: Span | null = null;
  for (let lateral = Math.min(...xs); lateral <= Math.max(...xs); lateral += 1) {
    for (let depth = Math.min(...ys); depth <= Math.max(...ys); depth += 1) {
      const p = { lateral, depth };
      if (!pointInPolygon(p, lumen)) continue;
      let near2 = Infinity;
      for (const q of atrium) near2 = Math.min(near2, (q.lateral - lateral) ** 2 + (q.depth - depth) ** 2);
      const from = Math.sqrt(near2);
      if (from < IVC_AT_MM[0] || from > IVC_AT_MM[1]) continue;
      let least: Span | null = null;
      for (let deg = 0; deg < 180; deg += 5) {
        const c = chord(lumen.outer, p, { lateral: Math.cos((deg * Math.PI) / 180), depth: Math.sin((deg * Math.PI) / 180) });
        if (c && (!least || c.mm < least.mm)) least = c;
      }
      if (least && (!best || least.mm > best.mm)) best = least;
    }
  }
  if (!best) throw new Error('the IVC is not seen where it is measured');
  return best;
}

/** The slice of a view at a cardiac and a breathing phase of the heart that is measured. */
export type Loop = (view: ViewId, cardiac: number, breathing: number) => Slice;

/** What is measured on a beating heart, in the views where it is measured on a patient. Lengths in mm. */
export interface VentricleSigns {
  readonly lvDiameter: number;
  /** Share of that diameter lost in the beat (PLAX). */
  readonly lvShortening: number;
  readonly ejectionFraction: number;
  readonly mapse: number;
  /** Thickness of the LV's wall at end-systole over that at end-diastole (PSAX). */
  readonly wallThickening: number;
  readonly rvToLv: number;
  /** Share of the RV's area lost in the beat (A4C). */
  readonly rvAreaChange: number;
  readonly tapse: number;
  readonly septumDiastole: number;
  readonly septumSystole: number;
  readonly papillaryGap: number;
  readonly ivcDiameter: number;
  readonly ivcCollapse: number;
}

/** Measures one beat of `phases` pictures at end-expiration, and the IVC at both ends of a breath. End-systole is the picture with the smallest LV. */
export function measureVentricles(loop: Loop, phases: number): VentricleSigns {
  const beat = Array.from({ length: phases }, (_, i) => i / phases);
  const smallest = (view: ViewId, chamber: string): Slice =>
    beat.map((c) => loop(view, c, 0)).reduce((a, b) => (chamberArea(b, chamber) < chamberArea(a, chamber) ? b : a));
  const [a4c, a4cEnd] = [loop('a4c', 0, 0), smallest('a4c', 'lv-cavity')];
  const [plax, plaxEnd] = [loop('plax', 0, 0), smallest('plax', 'lv-cavity')];
  const [psax, psaxEnd] = [loop('psax-pm', 0, 0), smallest('psax-pm', 'lv-cavity')];
  const [out, into] = [ivcDiameter(loop('subcostal-ivc', 0, 0)).mm, ivcDiameter(loop('subcostal-ivc', 0, 0.5)).mm];
  return {
    lvDiameter: lvDiameter(plax).mm,
    lvShortening: 1 - lvDiameter(plaxEnd).mm / lvDiameter(plax).mm,
    ejectionFraction: ejectionFraction(a4c, a4cEnd),
    mapse: ringTravel(a4c, a4cEnd, 'lv').mm,
    wallThickening: wallThickness(psaxEnd) / wallThickness(psax),
    rvToLv: rvToLv(a4c),
    rvAreaChange: 1 - chamberArea(a4cEnd, 'rv-cavity') / chamberArea(a4c, 'rv-cavity'),
    tapse: ringTravel(a4c, a4cEnd, 'rv').mm,
    septumDiastole: septumFlattening(psax),
    septumSystole: septumFlattening(psaxEnd),
    papillaryGap: papillaryGap(psaxEnd).mm,
    ivcDiameter: out,
    ivcCollapse: 1 - into / out,
  };
}

/** The findings whose criterion these measurements meet. A flat septum alone, or a collapsing IVC alone, is none. */
export function ventricleFindings(m: VentricleSigns): Finding[] {
  const c = CRITERIA;
  const met: [Finding, boolean][] = [
    ['lv-dilated', m.lvDiameter >= c.lvDilated.yes],
    ['lv-impaired', m.ejectionFraction <= c.lvEjection.yes && m.mapse <= c.mapse.yes],
    ['rv-dilated', m.rvToLv >= c.rvToLv.yes],
    ['rv-impaired', m.tapse <= c.tapse.yes],
    [
      'low-preload',
      m.lvDiameter <= c.lvSmall.yes && m.ejectionFraction >= c.lvVigorous.yes && m.papillaryGap <= c.papillaryGap.yes && m.ivcDiameter <= c.ivcSmall.yes && m.ivcCollapse >= c.ivcCollapse.yes,
    ],
  ];
  return met.filter(([, yes]) => yes).map(([f]) => f);
}
