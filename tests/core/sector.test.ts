import { describe, expect, it } from 'vitest';
import {
  AXES,
  DEFAULT_SECTOR,
  isInSector,
  makePose,
  patientToPlane,
  planeFromPose,
  planeToPatient,
  sectorOutline,
  signedDistanceToPlane,
  sub,
  norm,
  type Vec3,
} from '../../src/core';
import { expectVec } from './helpers';

const apex: Vec3 = [10, 0, 50];
const pose = makePose(apex, AXES.posterior, AXES.superior);

describe('defaults', () => {
  it('fixes the default sector at 90 degrees and 160 mm', () => {
    expect(DEFAULT_SECTOR).toEqual({ angleDeg: 90, depthMm: 160 });
  });
});

describe('planeFromPose', () => {
  it('has the apex as origin, the marker as lateral axis, the beam as depth axis', () => {
    const pl = planeFromPose(pose);
    expectVec(pl.origin, apex);
    expectVec(pl.lateral, AXES.superior);
    expectVec(pl.depth, AXES.posterior);
  });

  it('has normal = lateral x depth (here the patient right)', () => {
    expectVec(planeFromPose(pose).normal, AXES.right);
  });

  it('maps a patient point to (lateral, depth) and back (hand-worked)', () => {
    const pl = planeFromPose(pose);
    const q = patientToPlane([10, 30, 70], pl);
    expect(q.lateral).toBeCloseTo(20, 9);
    expect(q.depth).toBeCloseTo(30, 9);
    expectVec(planeToPatient({ lateral: 20, depth: 30 }, pl), [10, 30, 70]);
  });

  it('gives signed out-of-plane distance along the normal', () => {
    const pl = planeFromPose(pose);
    expect(signedDistanceToPlane([0, 30, 70], pl)).toBeCloseTo(10, 9); // 10 mm to the patient right
    expect(signedDistanceToPlane([25, 30, 70], pl)).toBeCloseTo(-15, 9);
  });
});

describe('sector', () => {
  const s = { angleDeg: 60, depthMm: 160 };
  const at = (deg: number, r: number) => ({
    lateral: r * Math.sin((deg * Math.PI) / 180),
    depth: r * Math.cos((deg * Math.PI) / 180),
  });

  it('contains points inside the angle and depth only', () => {
    expect(isInSector({ lateral: 0, depth: 50 }, s)).toBe(true);
    expect(isInSector(at(29, 100), s)).toBe(true);
    expect(isInSector(at(-29, 100), s)).toBe(true);
    expect(isInSector(at(31, 100), s)).toBe(false);
    expect(isInSector({ lateral: 0, depth: 161 }, s)).toBe(false);
    expect(isInSector({ lateral: 0, depth: -1 }, s)).toBe(false);
  });

  it('outline is apex then an arc from the non-marker edge to the marker edge, in plane, at full depth', () => {
    const pts = sectorOutline(pose, s, 8);
    expect(pts).toHaveLength(10);
    expectVec(pts[0]!, apex);
    const pl = planeFromPose(pose);
    for (const p of pts.slice(1)) {
      expect(norm(sub(p, apex))).toBeCloseTo(160, 6);
      expect(signedDistanceToPlane(p, pl)).toBeCloseTo(0, 9);
    }
    const first = patientToPlane(pts[1]!, pl);
    const last = patientToPlane(pts[9]!, pl);
    expect(first.lateral).toBeCloseTo(-80, 6);
    expect(last.lateral).toBeCloseTo(80, 6);
    expect(last.depth).toBeCloseTo(160 * Math.cos(Math.PI / 6), 6);
  });
});
