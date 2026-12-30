import type { PlanePoint } from '../core';
import { pickRegion, type Slice } from './geometry';

/**
 * Where the names stand while the heart beats (plan step R2): one place per
 * structure for the whole loop, so they can be read while the image moves
 * under them. It is the structure's own label point at end-diastole if it
 * still shows there at end-systole, else the one at end-systole if it shows
 * there at end-diastole (a ventricle shrinks into it), else the first.
 */
export function labelPlaces(diastole: Slice, systole: Slice): Map<string, PlanePoint> {
  const small = new Map(systole.regions.map((r) => [r.partId, r.anchor]));
  const shows = (s: Slice, id: string, q: PlanePoint): boolean => pickRegion(s, q)?.partId === id;
  const out = new Map(small);
  for (const { partId, anchor } of diastole.regions) {
    const other = small.get(partId);
    out.set(partId, other && !shows(systole, partId, anchor) && shows(diastole, partId, other) ? other : anchor);
  }
  return out;
}
