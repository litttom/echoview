/**
 * Chirality and size of the real model, measured from its meshes in the
 * patient frame (LPS: +x left, +y posterior, +z superior). A mirrored or
 * transposed heart fails here even if every mesh is valid.
 */
import { describe, expect, it } from 'vitest';
import { dot, sub, type PartMesh, type Vec3 } from '../../src/core';
import { LV_AXIS, buildHeartModel, bounds, vertexCentroid } from '../../src/anatomy';

const parts = buildHeartModel();
const mesh = (id: string): PartMesh => {
  const p = parts.find((q) => q.id === id);
  if (!p) throw new Error(`no part ${id}`);
  return p.mesh;
};
const c = (id: string): Vec3 => vertexCentroid(mesh(id));
const verts = (id: string): Vec3[] => {
  const p = mesh(id).positions;
  const out: Vec3[] = [];
  for (let i = 0; i < p.length; i += 3) out.push([p[i]!, p[i + 1]!, p[i + 2]!]);
  return out;
};
const X = 0, Y = 1, Z = 2;

describe('chirality (situs solitus, levocardia)', () => {
  it('puts the LV to the patient left of the RV, and the RV anterior to it', () => {
    expect(c('lv-cavity')[X]).toBeGreaterThan(c('rv-cavity')[X] + 15);
    expect(c('rv-cavity')[Y]).toBeLessThan(c('lv-cavity')[Y] - 10);
  });

  it('points the apex left, anterior and inferior of the base', () => {
    const base = c('la-cavity');
    const apex = verts('lv-wall').reduce((a, b) => (dot(sub(b, base), sub(b, base)) > dot(sub(a, base), sub(a, base)) ? b : a));
    expect(apex[X]).toBeGreaterThan(base[X] + 40);
    expect(apex[Y]).toBeLessThan(base[Y] - 40);
    expect(apex[Z]).toBeLessThan(base[Z] - 30);
    expect(apex[X]).toBeGreaterThan(40); // left of the midline
  });

  it('puts the aortic valve rightward of, posterior to and below the pulmonary valve at the base', () => {
    const av = c('aortic-valve');
    const pv = c('pulmonary-valve');
    expect(av[X]).toBeLessThan(pv[X] - 5);
    expect(av[Y]).toBeGreaterThan(pv[Y] + 5);
    expect(av[Z]).toBeLessThan(pv[Z]);
  });

  it('crosses the great arteries: the pulmonary trunk heads posterior and left, the ascending aorta up and right', () => {
    const pa = verts('pa-lumen');
    const ao = verts('aorta-lumen').filter((p) => p[Z] > c('aortic-valve')[Z] + 20 && p[Z] < c('aortic-valve')[Z] + 60 && p[Y] < 110);
    const aoMid = ao.reduce((s, p) => [s[0] + p[0] / ao.length, s[1] + p[1] / ao.length, s[2] + p[2] / ao.length] as Vec3, [0, 0, 0] as Vec3);
    const paMid = c('pa-lumen');
    expect(aoMid[X]).toBeLessThan(c('aortic-valve')[X]); // ascending aorta goes rightward
    expect(paMid[Y]).toBeGreaterThan(c('pulmonary-valve')[Y]); // PA goes posteriorly
    expect(paMid[X]).toBeGreaterThan(aoMid[X]);
    expect(pa.length).toBeGreaterThan(0);
  });

  it('puts the left atrium posterior to the other chambers, and the right atrium to its right', () => {
    const la = c('la-cavity');
    for (const id of ['lv-cavity', 'rv-cavity', 'ra-cavity']) expect(la[Y], id).toBeGreaterThan(c(id)[Y]);
    expect(c('ra-cavity')[X]).toBeLessThan(la[X] - 15);
    expect(c('ra-cavity')[X]).toBeLessThan(0); // right of the midline
  });

  it('brings the SVC in from above and the IVC from below into the right atrium', () => {
    const ra = c('ra-cavity');
    expect(c('svc-lumen')[Z]).toBeGreaterThan(ra[Z] + 30);
    expect(c('ivc-lumen')[Z]).toBeLessThan(ra[Z] - 30);
    expect(c('svc-lumen')[X]).toBeLessThan(0);
  });

  it('runs the descending aorta left of the midline, behind the left atrium', () => {
    const [laMin, laMax] = bounds(mesh('la-cavity'));
    const la = c('la-cavity');
    // the aorta at the left atrium's height, posterior to its centre, is the descending aorta
    const desc = verts('aorta-lumen').filter((p) => p[Z] > laMin[Z] && p[Z] < laMax[Z] && p[Y] > la[Y]);
    expect(desc.length).toBeGreaterThan(10);
    for (const p of desc) {
      expect(p[X]).toBeGreaterThan(0);
      expect(p[Y]).toBeGreaterThan(laMax[Y]);
    }
  });

  it('puts the liver right and below, and the left lung left', () => {
    expect(c('liver')[X]).toBeLessThan(0);
    expect(c('liver')[Z]).toBeLessThan(0);
    expect(c('lung-left')[X]).toBeGreaterThan(50);
    expect(c('lung-right')[X]).toBeLessThan(-50);
  });
});

describe('adult end-diastolic size (ASE normal ranges)', () => {
  const axial = (p: Vec3, o: Vec3) => dot(sub(p, o), LV_AXIS);
  const radial = (p: Vec3, o: Vec3) => {
    const d = sub(p, o);
    const t = dot(d, LV_AXIS);
    return Math.hypot(d[0] - t * LV_AXIS[0], d[1] - t * LV_AXIS[1], d[2] - t * LV_AXIS[2]);
  };
  const cav = verts('lv-cavity');
  const wall = verts('lv-wall');
  // the LV axis passes through the cavity's base-cap centre (its least-axial vertex ring's centroid)
  const tMin = Math.min(...cav.map((p) => dot(p, LV_AXIS)));
  const baseRing = cav.filter((p) => dot(p, LV_AXIS) < tMin + 0.01);
  const o = baseRing.reduce((s, p) => [s[0] + p[0] / baseRing.length, s[1] + p[1] / baseRing.length, s[2] + p[2] / baseRing.length] as Vec3, [0, 0, 0] as Vec3);

  it('LV internal diameter 42-58 mm and length 70-95 mm', () => {
    const d = 2 * Math.max(...cav.filter((p) => axial(p, o) < 20).map((p) => radial(p, o)));
    expect(d).toBeGreaterThanOrEqual(42);
    expect(d).toBeLessThanOrEqual(58);
    const len = Math.max(...cav.map((p) => axial(p, o)));
    expect(len).toBeGreaterThanOrEqual(70);
    expect(len).toBeLessThanOrEqual(95);
  });

  it('LV wall 6-11 mm at mid-ventricle', () => {
    const band = (ps: Vec3[]) => Math.max(...ps.filter((p) => Math.abs(axial(p, o) - 35) < 4).map((p) => radial(p, o)));
    const thick = band(wall) - band(cav);
    expect(thick).toBeGreaterThanOrEqual(6);
    expect(thick).toBeLessThanOrEqual(11);
  });

  it('aortic annulus 18-26 mm, left atrium 27-45 mm across', () => {
    const [lo, hi] = bounds(mesh('aortic-valve'));
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    expect(span + 2.6).toBeGreaterThanOrEqual(18); // + the gap to the wall on both sides
    expect(span + 2.6).toBeLessThanOrEqual(26);
    const [la0, la1] = bounds(mesh('la-cavity'));
    expect(la1[Y] - la0[Y]).toBeGreaterThanOrEqual(27);
    expect(la1[Y] - la0[Y]).toBeLessThanOrEqual(45);
  });
});
