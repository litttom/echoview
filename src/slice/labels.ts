import type { PlanePoint } from '../core';
import { pickRegion, pointInPolygon, type Slice, type SliceRegion } from './geometry';

/** Places looked at across a structure, at most. */
const GRID_CELLS = 200;

/** The middle of where a structure lies at both ends of the beat, or nothing if that is nowhere. */
function commonPlace(at: SliceRegion, onBoth: (q: PlanePoint) => boolean): PlanePoint | undefined {
  const points = at.polygons.flatMap((p) => p.outer);
  const range = (k: keyof PlanePoint): [number, number] => points.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
  const [x, y] = [range('lateral'), range('depth')];
  const step = Math.max(1, Math.sqrt(((x[1] - x[0]) * (y[1] - y[0])) / GRID_CELLS));
  const found = new Map<string, readonly [number, number]>();
  const place = (i: number, j: number): PlanePoint => ({ lateral: x[0] + (i + 0.5) * step, depth: y[0] + (j + 0.5) * step });
  for (let i = 0; place(i, 0).lateral < x[1]; i++) {
    for (let j = 0; place(0, j).depth < y[1]; j++) if (onBoth(place(i, j))) found.set(`${i} ${j}`, [i, j]);
  }
  // the one with most of its neighbours there too lies farthest from an edge
  let best: PlanePoint | undefined;
  let most = -1;
  for (const [i, j] of found.values()) {
    let n = 0;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (found.has(`${i + a} ${j + b}`)) n++;
    if (n > most) [most, best] = [n, place(i, j)];
  }
  return best;
}

/**
 * Where the names stand while the heart beats (plan step R2): one place per
 * structure for the whole loop, so they can be read while the image moves
 * under them. It is one of the structure's own label points, at end-diastole
 * or at end-systole, if it shows there at both; else the middle of where it
 * shows at both; else, for thin leaflets, the point at end-diastole.
 */
export function labelPlaces(diastole: Slice, systole: Slice): Map<string, PlanePoint> {
  const small = new Map(systole.regions.map((r) => [r.partId, r]));
  const out = new Map(systole.regions.map((r) => [r.partId, r.anchor]));
  for (const region of diastole.regions) {
    const { partId, anchor } = region;
    const other = small.get(partId);
    const shows = (s: Slice, r: SliceRegion | undefined, q: PlanePoint): boolean => r !== undefined && r.polygons.some((p) => pointInPolygon(q, p)) && pickRegion(s, q)?.partId === partId;
    const onBoth = (q: PlanePoint): boolean => shows(diastole, region, q) && shows(systole, other, q);
    const own = [anchor, ...(other ? [other.anchor] : [])].find(onBoth);
    out.set(partId, own ?? (other && commonPlace(region, onBoth)) ?? anchor);
  }
  return out;
}
