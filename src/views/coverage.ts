/**
 * What a preset's scan plane shows: per part, how much of it lies inside the
 * sector (cut) and how much of that is on top (visible), sampled on a grid in
 * the plane. Used by the preset tests and the views report.
 */
import { DEFAULT_SECTOR, isInSector, type Part, type PlanePoint, type SectorSettings } from '../core';
import { pickRegion, pointInPolygon, sliceParts, type Slice } from '../slice/geometry';
import { planeFromPose, type ProbePose } from '../core';

export interface PartCoverage {
  readonly partId: string;
  /** Area of the part's cut inside the sector, mm² (sampled), whether or not something paints over it. */
  readonly cutMm2: number;
  /** Area inside the sector where this part is the topmost one, mm² (sampled). */
  readonly visibleMm2: number;
  /** Whether any vertex of the cut lies inside the sector (catches cuts thinner than the grid). */
  readonly touchesSector: boolean;
}

export interface ViewCoverage {
  readonly slice: Slice;
  /** Every cut part (or those asked for), in the slice's painting order. */
  readonly parts: readonly PartCoverage[];
}

/** Grid step for the sampled areas, mm. */
export const COVERAGE_STEP_MM = 1;

/** `only`: measure just these parts, which is much quicker; the others are left out of `parts`. */
export function coverageOf(slice: Slice, sector: SectorSettings = DEFAULT_SECTOR, step = COVERAGE_STEP_MM, only?: readonly string[]): ViewCoverage {
  const wanted = only ? slice.regions.filter((r) => only.includes(r.partId)) : slice.regions;
  const half = (sector.angleDeg / 2) * (Math.PI / 180);
  const maxLat = sector.depthMm * Math.sin(half);
  const cut = new Map<string, number>();
  const vis = new Map<string, number>();
  const boxes = wanted.map((r) => {
    let l0 = Infinity, l1 = -Infinity, d0 = Infinity, d1 = -Infinity;
    for (const p of r.polygons) for (const q of p.outer) {
      l0 = Math.min(l0, q.lateral); l1 = Math.max(l1, q.lateral);
      d0 = Math.min(d0, q.depth); d1 = Math.max(d1, q.depth);
    }
    return { r, l0, l1, d0, d1 };
  });
  const cell = step * step;
  for (let d = step / 2; d < sector.depthMm; d += step) {
    for (let l = -maxLat + step / 2; l < maxLat; l += step) {
      const q: PlanePoint = { lateral: l, depth: d };
      if (!isInSector(q, sector)) continue;
      let near = !only;
      for (const b of boxes) {
        if (l < b.l0 || l > b.l1 || d < b.d0 || d > b.d1) continue;
        near = true;
        if (b.r.polygons.some((poly) => pointInPolygon(q, poly))) cut.set(b.r.partId, (cut.get(b.r.partId) ?? 0) + cell);
      }
      if (!near) continue;
      const top = pickRegion(slice, q);
      if (top) vis.set(top.partId, (vis.get(top.partId) ?? 0) + cell);
    }
  }
  const parts = wanted.map((r) => ({
    partId: r.partId,
    cutMm2: cut.get(r.partId) ?? 0,
    visibleMm2: vis.get(r.partId) ?? 0,
    touchesSector: r.polygons.some((p) => [p.outer, ...p.holes].some((ring) => ring.some((q) => isInSector(q, sector)))),
  }));
  return { slice, parts };
}

/** Slice the parts with the pose's scan plane and measure what it shows. */
export function coverageOfPose(parts: readonly Part[], pose: ProbePose, sector: SectorSettings = DEFAULT_SECTOR): ViewCoverage {
  return coverageOf(sliceParts(parts, planeFromPose(pose)), sector);
}

/** A part counts as shown when at least this much of it is visible in the sector, mm². */
export const SHOWN_MIN_MM2 = 25;

/** Whether the part is shown (visible area ≥ `SHOWN_MIN_MM2`). */
export function isShown(c: ViewCoverage, partId: string, minMm2 = SHOWN_MIN_MM2): boolean {
  return (c.parts.find((p) => p.partId === partId)?.visibleMm2 ?? 0) >= minMm2;
}

/** Whether the plane cuts the part anywhere inside the sector (even hidden under another part). */
export function isCut(c: ViewCoverage, partId: string): boolean {
  const p = c.parts.find((x) => x.partId === partId);
  return !!p && (p.cutMm2 > 0 || p.touchesSector);
}
