import { describe, expect, it } from 'vitest';
import { CONDITION_PATHS, END_SYSTOLE, REST_STATE, heartState, meshVolume, validateParts, withConditions, type HeartState, type Part, type Vec3 } from '../../src/core';
import {
  LV_AXIS,
  LV_BASE,
  MITRAL_CENTRE,
  MODELLED_CONDITIONS,
  STATE_PARTS,
  buildHeartModel,
  cardiac,
  createHeartModel,
  tissueMotion,
  verticesInside,
  type StatePart,
} from '../../src/anatomy';

/** The heart as a function of its state (plan step K1, §4 decisions 1 and 3). */

const rest = buildHeartModel();
const model = createHeartModel(rest);
const systole = heartState({ cardiac: END_SYSTOLE });
const get = (parts: readonly Part[], id: string): Part => {
  const p = parts.find((x) => x.id === id);
  if (!p) throw new Error(`no part ${id}`);
  return p;
};
const vertex = (p: Part, i: number): Vec3 => [p.mesh.positions[3 * i]!, p.mesh.positions[3 * i + 1]!, p.mesh.positions[3 * i + 2]!];
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const along = (p: Vec3): number => (p[0] - LV_BASE[0]) * LV_AXIS[0] + (p[1] - LV_BASE[1]) * LV_AXIS[1] + (p[2] - LV_BASE[2]) * LV_AXIS[2];
const cavity = (s: HeartState): number => meshVolume(get(model.parts(s), 'lv-cavity').mesh);
const ef = (conditions = REST_STATE.conditions): number =>
  1 - cavity(heartState({ cardiac: END_SYSTOLE, conditions })) / cavity(heartState({ conditions }));
/** How far the mitral ring moves towards the apex at end-systole, mm (MAPSE). */
const mapse = (conditions = REST_STATE.conditions): number =>
  along(tissueMotion(heartState({ cardiac: END_SYSTOLE, conditions })).toMoved(MITRAL_CENTRE)) - along(MITRAL_CENTRE);
/** Lateral LV wall thickness at mid-ventricle for a state, mm. */
const wall = (s: HeartState): number => {
  const m = tissueMotion(s);
  return dist(m.toMoved(cardiac(35, -LATERAL_EPI, 0)), m.toMoved(cardiac(35, -LATERAL_ENDO, 0)));
};
// radii of the model at t = 35: 23 and 31.5 mm half-ellipses from t = 16 to the apexes at 82 and 91 mm
const LATERAL_ENDO = 23 * Math.sqrt(1 - (19 / 66) ** 2);
const LATERAL_EPI = 31.5 * Math.sqrt(1 - (19 / 75) ** 2);

describe('the rest state is the v1 heart', () => {
  it('uses the very same meshes, so presets, landmarks and the quiz stay pinned', () => {
    const parts = model.parts(REST_STATE);
    expect(parts.map((p) => p.id)).toEqual(rest.map((p) => p.id));
    parts.forEach((p, i) => expect(p.mesh, p.id).toBe(rest[i]!.mesh));
  });

  it('moves nothing', () => {
    const m = tissueMotion(REST_STATE);
    for (const p of [MITRAL_CENTRE, cardiac(40, 27, 0), [0, 0, 0] as Vec3]) expect(m.toMoved(p)).toEqual(p);
  });

  it('comes back at the end of every beat', () => {
    model.parts(heartState({ cardiac: 1 })).forEach((p, i) => expect(p.mesh).toBe(rest[i]!.mesh));
  });
});

describe('no global model', () => {
  it('two models share no cache, and building twice gives equal, separate parts', () => {
    const again = buildHeartModel();
    expect(again).not.toBe(rest);
    expect(again).toEqual(rest);
    const a = createHeartModel(rest).parts(systole);
    const b = createHeartModel(rest).parts(systole);
    expect(get(a, 'lv-wall').mesh).not.toBe(get(b, 'lv-wall').mesh);
  });
});

describe('a moved state', () => {
  const moved = model.parts(systole);

  it('keeps the part ids, their order and their triangles; only vertices move', () => {
    expect(moved.map((p) => p.id)).toEqual(rest.map((p) => p.id));
    moved.forEach((p, i) => {
      expect(p.mesh.indices, p.id).toBe(rest[i]!.mesh.indices);
      expect(p.mesh.positions.length, p.id).toBe(rest[i]!.mesh.positions.length);
    });
  });

  it('is a valid model at every phase: closed outward meshes, each part inside its parent', () => {
    for (const phase of [0.1, 0.2, END_SYSTOLE, 0.6, 0.9]) {
      const parts = model.parts(heartState({ cardiac: phase, breathing: phase }));
      expect(validateParts(parts), `phase ${phase}`).toEqual([]);
    }
    for (const p of moved) {
      if (p.inside === undefined || p.mesh === get(rest, p.id).mesh) continue;
      expect(verticesInside(p.mesh, get(moved, p.inside).mesh), `${p.id} inside ${p.inside}`).toBe(p.mesh.positions.length / 3);
    }
  });

  it('builds static parts once: the context round the heart is the same mesh in every phase', () => {
    for (const id of ['chest', 'sternum', 'lung-left', 'lung-right', 'liver']) expect(get(moved, id).mesh, id).toBe(get(rest, id).mesh);
    expect(get(moved, 'lv-wall').mesh).not.toBe(get(rest, 'lv-wall').mesh);
  });

  it('builds a phase once and gives it back for the next pose', () => {
    expect(get(model.parts(heartState({ cardiac: END_SYSTOLE })), 'lv-wall').mesh).toBe(get(moved, 'lv-wall').mesh);
    // breathing does not move the left ventricle, so it does not rebuild it either
    expect(get(model.parts(heartState({ cardiac: END_SYSTOLE, breathing: 0.5 })), 'lv-wall').mesh).toBe(get(moved, 'lv-wall').mesh);
  });

  it('never holds more mesh data than its ceiling', () => {
    const limit = 1_000_000;
    const small = createHeartModel(rest, { cacheBytes: limit });
    for (let i = 1; i < 12; i++) {
      small.parts(heartState({ cardiac: i / 12 }));
      expect(small.cacheBytes()).toBeLessThanOrEqual(limit);
    }
    expect(small.cacheBytes()).toBeGreaterThan(0);
  });
});

describe('the left ventricle contracts', () => {
  it('ejects a normal fraction, thickens its wall and pulls the mitral ring down', () => {
    expect(ef()).toBeGreaterThanOrEqual(0.55);
    expect(ef()).toBeLessThanOrEqual(0.75);
    expect(mapse()).toBeGreaterThan(12);
    expect(mapse()).toBeLessThan(18);
    expect(wall(systole) / wall(REST_STATE)).toBeGreaterThan(1.3);
  });

  it('keeps its muscle: the wall volume changes by less than a tenth', () => {
    const muscle = (s: HeartState) => meshVolume(get(model.parts(s), 'lv-wall').mesh) - cavity(s);
    expect(Math.abs(muscle(systole) / muscle(REST_STATE) - 1)).toBeLessThan(0.1);
  });

  it('empties steadily to end-systole and fills again', () => {
    const v = Array.from({ length: 21 }, (_, i) => cavity(heartState({ cardiac: i / 20 })));
    const es = v.indexOf(Math.min(...v));
    expect(es / 20).toBeCloseTo(END_SYSTOLE, 1);
    for (let i = 1; i <= es; i++) expect(v[i]!).toBeLessThan(v[i - 1]!);
    for (let i = es + 1; i < v.length; i++) expect(v[i]!).toBeGreaterThanOrEqual(v[i - 1]! - 1);
  });

  it('follows the inward and lengthwise contraction parameters separately', () => {
    const weak = withConditions({ lv: { inward: 0.35, lengthwise: 0.5 } });
    expect(ef(weak)).toBeLessThanOrEqual(0.35);
    expect(mapse(weak)).toBeLessThanOrEqual(8);
    const weakState = heartState({ cardiac: END_SYSTOLE, conditions: weak });
    expect(wall(weakState)).toBeLessThan(wall(systole));
    // lengthwise alone moves the ring, inward alone does not
    expect(mapse(withConditions({ lv: { inward: 0.35 } }))).toBeCloseTo(mapse(), 6);
    expect(mapse(withConditions({ lv: { lengthwise: 0 } }))).toBeCloseTo(0, 6);
    // the resting heart is the same: contraction only shows in the beat
    expect(cavity(heartState({ conditions: weak }))).toBeCloseTo(cavity(REST_STATE), 3);
  });
});

describe('rest tissue to moved tissue', () => {
  // points through the wall, the cavity, the septum, the atria and beyond, in cardiac coordinates
  const points: Vec3[] = [];
  for (const t of [-45, -30, -15, -5, 0, 5, 12, 25, 40, 60, 75, 85, 95])
    for (const r of [0, 6, 15, 22, 27, 31, 36, 50, 70])
      for (const a of [0.3, 1.7, 2.9, 4.4, 5.6]) points.push(cardiac(t, r * Math.cos(a), r * Math.sin(a)));

  it('carries every vertex of the muscle to where the moved mesh has it', () => {
    const m = tissueMotion(systole);
    const parts = model.parts(systole);
    for (const id of ['lv-wall', 'lv-cavity', 'iv-septum']) {
      const from = get(rest, id);
      const to = get(parts, id);
      for (let i = 0; i < from.mesh.positions.length / 3; i += 7) expect(dist(m.toMoved(vertex(from, i)), vertex(to, i)), `${id} ${i}`).toBeLessThan(0.001);
    }
  });

  it('can be undone: a moved point finds the rest tissue it came from', () => {
    for (const phase of [0.15, END_SYSTOLE, 0.5]) {
      const m = tissueMotion(heartState({ cardiac: phase }));
      for (const p of points) expect(dist(m.toRest(m.toMoved(p)), p), `phase ${phase}, ${p.map((x) => x.toFixed(1)).join(' ')}`).toBeLessThan(0.05);
    }
  });

  it('is smooth: neighbouring tissue stays together, so grain cannot tear', () => {
    const m = tissueMotion(systole);
    const h = 0.5;
    for (const p of points)
      for (const q of [[p[0] + h, p[1], p[2]], [p[0], p[1] + h, p[2]], [p[0], p[1], p[2] + h]] as Vec3[]) {
        const d = dist(m.toMoved(p), m.toMoved(q));
        expect(d).toBeGreaterThan(0.2 * h);
        expect(d).toBeLessThan(2.5 * h);
      }
  });

  it('leaves the chest wall and the probe where they are', () => {
    const m = tissueMotion(systole);
    for (const p of [[0, 0, 0], [-10, 2, 40], [60, 20, -20], [0, 230, 60]] as Vec3[]) expect(dist(m.toMoved(p), p)).toBeLessThan(1e-9);
  });
});

describe('parts that exist only in some states', () => {
  it('declares the effusions, with when they are there, and has none of them in the normal heart', () => {
    const ids = STATE_PARTS.map((p) => p.id);
    expect(ids).toEqual(['pericardial-fluid', 'pleural-fluid-left', 'pleural-fluid-right']);
    for (const p of STATE_PARTS) {
      expect(p.kind).toBe('fluid');
      expect(p.presentIn(REST_STATE.conditions), p.id).toBe(false);
      expect(rest.some((r) => r.id === p.id), p.id).toBe(false);
      expect(rest.some((r) => r.id === p.paintAfter), p.id).toBe(true);
    }
    const present = (o: Parameters<typeof withConditions>[0]) => STATE_PARTS.filter((p) => p.presentIn(withConditions(o))).map((p) => p.id);
    expect(present({ pericardialFluid: { posteriorMm: 10 } })).toEqual(['pericardial-fluid']);
    expect(present({ pericardialFluid: { anteriorMm: 10 } })).toEqual(['pericardial-fluid']);
    expect(present({ pleuralFluid: { leftMm: 10 } })).toEqual(['pleural-fluid-left']);
    expect(present({ pleuralFluid: { rightMm: 10 } })).toEqual(['pleural-fluid-right']);
  });

  it('puts a modelled one into the parts only in its states, in its painting place', () => {
    const fluid: StatePart = {
      id: 'test-fluid', label: 'Test fluid', colour: '#223344', kind: 'fluid', inside: 'chest', paintAfter: 'pericardium', follows: ['cardiac'],
      presentIn: (c) => c.lv.inward < 1,
      mesh: (_conditions, parts) => get(parts, 'papillary-anterolateral').mesh,
    };
    const m = createHeartModel(rest, { stateParts: [fluid] });
    expect(m.parts(REST_STATE).some((p) => p.id === 'test-fluid')).toBe(false);
    const conditions = withConditions({ lv: { inward: 0.5 } });
    const parts = m.parts(heartState({ cardiac: END_SYSTOLE, conditions }));
    const i = parts.findIndex((p) => p.id === 'test-fluid');
    expect(parts[i - 1]!.id).toBe('pericardium');
    expect(validateParts(parts)).toEqual([]);
    // it moves with the tissue it lies in
    expect(parts[i]!.mesh.positions).toEqual(get(parts, 'papillary-anterolateral').mesh.positions);
    expect(m.parts(heartState({ conditions })).some((p) => p.id === 'test-fluid')).toBe(true);
  });

  it('answers to every condition there is, so no state shows a normal heart in place of a pathology', () => {
    expect([...MODELLED_CONDITIONS].sort()).toEqual([...CONDITION_PATHS].sort());
    const shape = (s: HeartState): string => JSON.stringify(model.parts(s).map((p) => Array.from(p.mesh.positions)));
    const normal = shape(heartState({ cardiac: 0.2, breathing: 0.3 }));
    for (const o of [{ lv: { size: 1.2 } }, { septum: { diastole: 1 } }, { septum: { systole: 1 } }]) expect(shape(heartState({ cardiac: 0.2, breathing: 0.3, conditions: withConditions(o) })), JSON.stringify(o)).not.toBe(normal);
  });
});
