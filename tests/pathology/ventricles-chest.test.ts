import { describe, expect, it, vi } from 'vitest';
import { END_SYSTOLE, NORMAL_CONDITIONS, heartState, validateParts, withConditions, type PartMesh, type Vec3 } from '../../src/core';
import { MODEL_TRIANGLE_BUDGET, pointInMesh, tissueMotion, triangleCount } from '../../src/anatomy';
import { NAMED_CONDITIONS, namedCondition } from '../../src/pathology';
import { pickRegion, pointInPolygon } from '../../src/slice/geometry';
import { VIEW_IDS } from '../../src/views';
import { cut, model, phasesOf, rest } from './helpers';

/** Hearts with low preload or a changed ventricle hold together and fit in the chest (plan step P3). What they show is measured in `ventricles.test.ts`. */

vi.setConfig({ testTimeout: 60_000 }); // slow on CI

const IDS = ['lv-dilated', 'lv-impaired', 'rv-dilated', 'rv-dilated-volume', 'rv-dilated-pressure', 'rv-impaired', 'low-preload'];

const vertices = (m: PartMesh): Vec3[] => Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!]);
/** Vertices of a part that stick out of the part they lie in by more than 0.1 mm: facets of two meshes may cross by a hair. */
const outside = (m: PartMesh, host: PartMesh): number => {
  const all = vertices(m);
  const c = [0, 1, 2].map((k) => all.reduce((a, v) => a + v[k]!, 0) / all.length);
  return all.filter((v) => {
    if (pointInMesh(v, host)) return false;
    const len = Math.hypot(v[0] - c[0]!, v[1] - c[1]!, v[2] - c[2]!);
    return !pointInMesh([0, 1, 2].map((k) => v[k]! + (0.1 * (c[k]! - v[k]!)) / len) as unknown as Vec3, host);
  }).length;
};
const meshOf = (id: string): PartMesh => rest.find((p) => p.id === id)!.mesh;

it('the RV stays inside its wall at any size up to twice the normal one', () => {
  for (const size of [0.6, 1.3, 1.6, 2]) {
    for (const cardiac of [0, 0.2, END_SYSTOLE]) {
      const parts = model.parts(heartState({ cardiac, conditions: withConditions({ rv: { size } }) }));
      const mesh = (id: string): PartMesh => parts.find((p) => p.id === id)!.mesh;
      expect(outside(mesh('rv-cavity'), mesh('rv-wall')), `size ${size} at ${cardiac}`).toBe(0);
    }
  }
});

describe.each(IDS)('%s is a sound heart in its chest', (id) => {
  const { conditions } = NAMED_CONDITIONS.find((c) => c.id === id) ?? { conditions: NORMAL_CONDITIONS };

  it('is not the normal heart, and has closed meshes within the triangle budget, each chamber inside its wall', () => {
    expect(conditions).not.toEqual(NORMAL_CONDITIONS);
    for (const s of phasesOf(conditions)) {
      const parts = model.parts(s);
      expect(validateParts(parts)).toEqual([]);
      expect(triangleCount(parts)).toBeLessThanOrEqual(MODEL_TRIANGLE_BUDGET);
      for (const p of parts.filter((x) => /^(lv|rv|la|ra)-cavity$|leaflet|tricuspid|papillary/.test(x.id))) {
        const host = parts.find((x) => x.id === p.inside)!.mesh;
        expect(outside(p.mesh, host), `${p.id} in ${p.inside} at ${s.cardiac}`).toBe(0);
      }
    }
  }, 30_000);

  it('stays off the breastbone and the skin', () => {
    const skin = vertices(meshOf('chest'));
    for (const cardiac of [0, END_SYSTOLE]) {
      for (const p of model.parts(heartState({ cardiac, conditions })).filter((x) => /^(pericardium|(lv|rv|la|ra|rvot|pa)-wall)$/.test(x.id))) {
        for (const v of vertices(p.mesh)) {
          expect(pointInMesh(v, meshOf('sternum')), `${p.id} ${v}`).toBe(false);
          expect(pointInMesh(v, meshOf('chest')), `${p.id} ${v}`).toBe(true);
          expect(Math.min(...skin.map((q) => Math.hypot(q[0] - v[0], q[1] - v[1], q[2] - v[2]))), `${p.id} ${v}`).toBeGreaterThan(4);
        }
      }
    }
  });

  // the model leaves a gap between the heart and its sac, 8 to 10 mm across where a view cuts it at a slant, through which its surroundings show, in the normal heart too
  it('lets lung, liver and bone show inside the pericardium only in the thin gap along the sac, and stays inside the chest, in any view', () => {
    const toOutline = (p: { lateral: number; depth: number }, ring: readonly { lateral: number; depth: number }[]): number =>
      Math.min(...ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        const [dx, dy] = [b.lateral - a.lateral, b.depth - a.depth];
        const k = Math.max(0, Math.min(1, ((p.lateral - a.lateral) * dx + (p.depth - a.depth) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(p.lateral - a.lateral - k * dx, p.depth - a.depth - k * dy);
      }));
    for (const view of VIEW_IDS) {
      for (const cardiac of [0, END_SYSTOLE]) {
        const slice = cut(view, heartState({ cardiac, conditions }));
        const normal = cut(view, heartState({ cardiac }));
        expect(slice.warnings).toEqual([]);
        const sac = slice.regions.find((r) => r.partId === 'pericardium')?.polygons ?? [];
        for (let depth = 3; depth <= 220; depth += 5) {
          for (let lateral = -Math.min(depth, 110); lateral <= Math.min(depth, 110); lateral += 5) {
            const p = { lateral, depth };
            const top = pickRegion(slice, p);
            if (/^(sternum|liver|lung|rib)/.test(top?.partId ?? '')) {
              for (const s of sac.filter((x) => pointInPolygon(p, { outer: x.outer, holes: [] }))) expect(toOutline(p, s.outer), `${top!.partId}, ${view} ${lateral},${depth}`).toBeLessThan(10);
            }
            if (!pickRegion(normal, p)) expect(top, `${view} ${lateral},${depth}`).toBeUndefined();
            else expect(top, `${view} ${lateral},${depth}`).toBeDefined();
          }
        }
      }
    }
  });

  it('keeps pericardial fluid between the muscle and its sac all round', () => {
    const wet = withConditions({ ...conditions, pericardialFluid: namedCondition('pericardial-effusion-moderate').conditions.pericardialFluid });
    for (const cardiac of [0, END_SYSTOLE]) {
      const slice = cut('psax-pm', heartState({ cardiac, conditions: wet }));
      const sac = slice.regions.find((r) => r.partId === 'pericardium')!.polygons[0]!.outer;
      const c = { lateral: sac.reduce((a, p) => a + p.lateral, 0) / sac.length, depth: sac.reduce((a, p) => a + p.depth, 0) / sac.length };
      for (let k = 0; k < 24; k++) {
        const a = (2 * Math.PI * k) / 24;
        const seen: string[] = [];
        for (let r = 0; r < 130 && seen.at(-1) !== 'pericardium'; r += 0.5) {
          const part = pickRegion(slice, { lateral: c.lateral + r * Math.cos(a), depth: c.depth + r * Math.sin(a) })?.partId ?? 'nothing';
          if (seen.at(-1) !== part) seen.push(part);
        }
        expect(seen.slice(-2), `${cardiac} direction ${k}: ${seen.join(' > ')}`).toEqual(['pericardial-fluid', 'pericardium']);
      }
    }
  });

  it('moves about as smoothly as the normal heart, can be undone, and leaves the skin where it is', () => {
    const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    /** How far apart two neighbours end up, for each mm between them. */
    const stretch = (m: ReturnType<typeof tissueMotion>, p: Vec3): number => dist(m.toMoved([p[0] + 0.5, p[1], p[2]]), m.toMoved(p)) / 0.5;
    const heart = ['lv-wall', 'rv-wall', 'iv-septum', 'la-wall', 'ra-wall', 'pericardium', 'ivc-wall'].flatMap((x) => vertices(meshOf(x)).filter((_, i) => i % 9 === 0));
    for (const [cardiac, breathing] of [[0, 0], [0.2, 0.3], [END_SYSTOLE, 0.5]] as const) {
      const m = tissueMotion(heartState({ cardiac, breathing, conditions }));
      const steepest = Math.max(1, ...heart.map((p) => stretch(tissueMotion(heartState({ cardiac, breathing })), p)));
      for (const p of heart) {
        expect(dist(m.toRest(m.toMoved(p)), p), `${cardiac}: ${p}`).toBeLessThan(0.1);
        expect(stretch(m, p), `${cardiac}: ${p}`).toBeGreaterThan(0.1);
        expect(stretch(m, p), `${cardiac}: ${p}`).toBeLessThan(1.5 * steepest);
      }
      for (const p of [[0, 0, 0], [-10, 2, 40], [60, 20, -20], [0, 230, 60]] as Vec3[]) expect(dist(m.toMoved(p), p)).toBeLessThan(1e-9);
    }
  });
});
