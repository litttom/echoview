import { describe, expect, it } from 'vitest';
import { END_SYSTOLE, NORMAL_CONDITIONS, heartState, validateParts, withConditions, type Conditions, type PartMesh, type Vec3 } from '../../src/core';
import { AORTA_CENTRELINE, pointInMesh } from '../../src/anatomy';
import { namedCondition } from '../../src/pathology';
import { pickRegion } from '../../src/slice/geometry';
import { shadeOf } from '../../src/slice/shading';
import { VIEW_IDS } from '../../src/views';
import { FLUIDS, cut, model, phasesOf, rest, still } from './helpers';

/** Fluid lies between the right layers and leaves everything else as it was (plan step P2). */

const CASES: readonly (readonly [string, () => Conditions])[] = [
  ...['pericardial-effusion-moderate', 'pericardial-effusion-large', 'pleural-effusion-left', 'pleural-effusion-right'].map((id) => [id, () => namedCondition(id).conditions] as const),
  ['all fluids at once', () => withConditions({ pericardialFluid: namedCondition('pericardial-effusion-large').conditions.pericardialFluid, pleuralFluid: { leftMm: namedCondition('pleural-effusion-left').conditions.pleuralFluid.leftMm, rightMm: namedCondition('pleural-effusion-right').conditions.pleuralFluid.rightMm } })],
];
const PHASES = [0, END_SYSTOLE];
const YIELDS = new Set(['chest', 'lung-left', 'lung-right', 'liver', 'pericardium', ...FLUIDS]);
const vertices = (m: PartMesh): Vec3[] => Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!]);
const partOf = (id: string) => rest.find((p) => p.id === id)!;
const distanceTo = (p: Vec3, points: readonly Vec3[]): number => Math.min(...points.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])));

for (const [name, conditions] of CASES) {
  describe(name, () => {
    it('makes sound closed meshes that keep their vertices through the beat', () => {
      const first = model.parts(still(conditions()));
      expect(first.filter((p) => p.kind === 'fluid').length).toBeGreaterThan(0);
      for (const s of phasesOf(conditions())) {
        const parts = model.parts(s);
        expect(validateParts(parts)).toEqual([]);
        expect(parts.map((p) => [p.id, p.mesh.positions.length])).toEqual(first.map((p) => [p.id, p.mesh.positions.length]));
      }
    });

    it('covers no part of the heart or of a vessel in any view', () => {
      for (const view of VIEW_IDS) {
        for (const cardiac of PHASES) {
          const slice = cut(view, heartState({ cardiac, conditions: conditions() }));
          const dry = cut(view, heartState({ cardiac, conditions: NORMAL_CONDITIONS }));
          expect(slice.warnings).toEqual([]);
          for (let depth = 3; depth <= 220; depth += 5) {
            for (let lateral = -Math.min(depth, 110); lateral <= Math.min(depth, 110); lateral += 5) {
              const was = pickRegion(dry, { lateral, depth })?.partId;
              if (was !== undefined && !YIELDS.has(was)) expect(pickRegion(slice, { lateral, depth })?.partId, `${view} ${cardiac} ${lateral},${depth}`).toBe(was);
              // and it never leaves the chest
              if (was === undefined) expect(pickRegion(slice, { lateral, depth }), `${view} ${lateral},${depth}`).toBeUndefined();
            }
          }
        }
      }
    });

    it('stays clear of the skin, the breastbone and the descending aorta', () => {
      const skin = vertices(partOf('chest').mesh);
      const bone = partOf('sternum').mesh;
      const aorta = partOf('aorta-wall').mesh;
      const descending = AORTA_CENTRELINE.slice(7);
      const fluid = model.parts(still(conditions())).filter((p) => p.kind === 'fluid' || p.id === 'pericardium');
      for (const p of fluid) {
        for (const v of vertices(p.mesh)) {
          expect(pointInMesh(v, partOf('chest').mesh), `${p.id} ${v}`).toBe(true);
          expect(distanceTo(v, skin), `${p.id} ${v}`).toBeGreaterThan(4);
          expect(pointInMesh(v, bone), `${p.id} ${v}`).toBe(false);
          if (v[1] > 135 && distanceTo(v, descending) < 60) expect(pointInMesh(v, aorta), `${p.id} ${v}`).toBe(false);
        }
      }
    });

    it('is black in the image and named where it is seen', () => {
      const fluid = model.parts(still(conditions())).filter((p) => p.kind === 'fluid');
      for (const p of fluid) {
        expect(shadeOf(p)).toBe('blood');
        expect(p.label).toMatch(/fluid$/);
      }
      for (const view of ['plax', 'subcostal-4c', 'a4c', 'psax-pm'] as const) {
        const slice = cut(view, still(conditions()));
        for (const r of slice.regions.filter((x) => x.kind === 'fluid')) expect(pickRegion(slice, r.anchor)?.partId, view).toBe(r.partId);
      }
    });
  });
}

describe('pericardial fluid and its sac', () => {
  it('fluid touches the pericardium on the outside: no lung, liver or chest wall lies inside the sac behind the ventricles', () => {
    for (const id of ['pericardial-effusion-moderate', 'pericardial-effusion-large']) {
      for (const s of phasesOf(namedCondition(id).conditions)) {
        const slice = cut('psax-pm', s);
        // outwards from the middle of the ventricle: muscle, fluid, pericardium, with nothing else between
        const sac = slice.regions.find((r) => r.partId === 'pericardium')!.polygons[0]!.outer;
        const c = { lateral: sac.reduce((a, p) => a + p.lateral, 0) / sac.length, depth: sac.reduce((a, p) => a + p.depth, 0) / sac.length };
        for (let k = 0; k < 24; k++) {
          const a = (2 * Math.PI * k) / 24;
          const seen: string[] = [];
          for (let r = 0; r < 120; r += 0.5) {
            const part = pickRegion(slice, { lateral: c.lateral + r * Math.cos(a), depth: c.depth + r * Math.sin(a) })?.partId ?? 'nothing';
            if (seen.at(-1) !== part) seen.push(part);
            if (part === 'pericardium') break;
          }
          expect(seen.slice(-2), `${id} ${s.cardiac} direction ${k}: ${seen.join(' > ')}`).toEqual(['pericardial-fluid', 'pericardium']);
          expect(seen, `${id} ${s.cardiac} direction ${k}`).not.toContain('chest');
        }
      }
    }
  });

  it('the heart keeps beating inside: the ventricle moves as in the normal heart', () => {
    const { conditions } = namedCondition('pericardial-effusion-large');
    const wall = (c: Conditions, cardiac: number) => model.parts(heartState({ cardiac, conditions: c })).find((p) => p.id === 'lv-wall')!.mesh.positions;
    expect(Array.from(wall(conditions, END_SYSTOLE))).toEqual(Array.from(wall(NORMAL_CONDITIONS, END_SYSTOLE)));
    expect(Array.from(wall(conditions, END_SYSTOLE))).not.toEqual(Array.from(wall(conditions, 0)));
  });

  it('refuses more fluid than there is room for, instead of showing less', () => {
    expect(() => model.parts(still(withConditions({ pericardialFluid: { posteriorMm: 60 } })))).toThrow(/pericardialFluid\.posteriorMm/);
    expect(() => model.parts(still(withConditions({ pleuralFluid: { leftMm: 100 } })))).toThrow(/pleuralFluid\.leftMm/);
  });
});
