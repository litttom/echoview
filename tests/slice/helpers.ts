import { expect } from 'vitest';
import { makePose, planeFromPose, type PlanePoint, type ScanPlane, type Vec3 } from '../../src/core';

/** Shoelace area in (lateral, depth) axes: positive = counter-clockwise there. */
export function area(ring: readonly PlanePoint[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.lateral * q.depth - q.lateral * p.depth;
  }
  return a / 2;
}

/** Drop repeated and collinear points (tolerance in mm), for comparing rings by their corners. */
export function corners(ring: readonly PlanePoint[], tol = 1e-6): PlanePoint[] {
  let pts = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return Math.hypot(p.lateral - q.lateral, p.depth - q.depth) > tol;
  });
  let changed = true;
  while (changed && pts.length > 2) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length]!;
      const b = pts[i]!;
      const c = pts[(i + 1) % pts.length]!;
      const cr = (b.lateral - a.lateral) * (c.depth - a.depth) - (b.depth - a.depth) * (c.lateral - a.lateral);
      const len = Math.hypot(c.lateral - a.lateral, c.depth - a.depth) || 1;
      if (Math.abs(cr) / len <= tol) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** The ring's corners equal `expected` as a cyclic sequence in the same direction (any start point). */
export function expectRing(ring: readonly PlanePoint[], expected: readonly [number, number][], digits = 6): void {
  const c = corners(ring);
  expect(c.length, `corners ${JSON.stringify(c)}`).toBe(expected.length);
  const tol = 10 ** -digits;
  const close = (p: PlanePoint, e: readonly [number, number]) =>
    Math.abs(p.lateral - e[0]) < tol && Math.abs(p.depth - e[1]) < tol;
  const start = c.findIndex((p) => close(p, expected[0]!));
  expect(start, `first expected corner ${JSON.stringify(expected[0])} in ${JSON.stringify(c)}`).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < expected.length; i++) {
    const p = c[(start + i) % c.length]!;
    expect(close(p, expected[i]!), `corner ${i}: got ${JSON.stringify(p)}, want ${JSON.stringify(expected[i])}`).toBe(true);
  }
}

/** No two consecutive points of the ring coincide. */
export function expectNoRepeats(ring: readonly PlanePoint[], tol = 1e-9): void {
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    expect(Math.hypot(p.lateral - q.lateral, p.depth - q.depth), `points ${i} and ${i + 1}`).toBeGreaterThan(tol);
  });
}

/**
 * Axial plane z = `z` seen from the front: apex at (0, 0, z), beam posterior
 * (+y, so depth = y), marker patient left (+x, so lateral = x), normal superior.
 */
export function axialPlane(z = 0, marker: Vec3 = [1, 0, 0]): ScanPlane {
  return planeFromPose(makePose([0, 0, z], [0, 1, 0], marker));
}
