import { describe, expect, it } from 'vitest';
import { END_SYSTOLE, REST_STATE, cross, dot, heartState, meshVolume, normalize, scale, sub, withConditions, type HeartState, type Part, type Vec3 } from '../../src/core';
import {
  AORTIC_VALVE, EJECTION_START, FILLING_START, IVC_CENTRELINE, LV_AXIS, LV_BASE, MITRAL_CENTRE, TRICUSPID_CENTRE,
  avOpening, buildHeartModel, createHeartModel, pointInMesh, semilunarOpening, tissueMotion, vertexCentroid,
} from '../../src/anatomy';

/** The whole normal beat (plan step R2), measured on the model: both ventricles, atria, valves, papillary muscles, and the IVC in a breath. */

const rest = buildHeartModel();
const model = createHeartModel(rest);
const systole = heartState({ cardiac: END_SYSTOLE });
const get = (parts: readonly Part[], id: string): Part => parts.find((x) => x.id === id)!;
const volume = (id: string, s: HeartState): number => meshVolume(get(model.parts(s), id).mesh) / 1000;
const along = (p: Vec3): number => dot(sub(p, LV_BASE), LV_AXIS);
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const vertices = (p: Part): Vec3[] => Array.from({ length: p.mesh.positions.length / 3 }, (_, i) => [p.mesh.positions[3 * i]!, p.mesh.positions[3 * i + 1]!, p.mesh.positions[3 * i + 2]!]);
const PHASES = 48;
const beat = Array.from({ length: PHASES }, (_, i) => heartState({ cardiac: i / PHASES }));

/** The tricuspid ring's free-wall side: the point of the leaflets' hinge line furthest from the LV's axis. */
const freeWallRing = vertices(get(rest, 'tricuspid-valve'))
  .filter((p) => along(p) < along(TRICUSPID_CENTRE) + 1)
  .reduce((a, b) => (dist(b, MITRAL_CENTRE) > dist(a, MITRAL_CENTRE) ? b : a));
const tapse = (conditions = REST_STATE.conditions): number => along(tissueMotion(heartState({ cardiac: END_SYSTOLE, conditions })).toMoved(freeWallRing)) - along(freeWallRing);
const rvEf = (conditions = REST_STATE.conditions): number => 1 - volume('rv-cavity', heartState({ cardiac: END_SYSTOLE, conditions })) / volume('rv-cavity', heartState({ conditions }));

describe('the right ventricle', () => {
  it('ejects a normal fraction, and its free-wall ring comes down more than 17 mm (TAPSE)', () => {
    expect(rvEf()).toBeGreaterThanOrEqual(0.45);
    expect(rvEf()).toBeLessThanOrEqual(0.7);
    expect(tapse()).toBeGreaterThan(17);
    expect(tapse()).toBeLessThan(28);
  });

  it('keeps its muscle, so its thin wall thickens', () => {
    const muscle = (s: HeartState) => volume('rv-wall', s) - volume('rv-cavity', s);
    expect(Math.abs(muscle(systole) / muscle(REST_STATE) - 1)).toBeLessThan(0.1);
  });

  it('contracts apart from the left: each has its own settings, inward and lengthwise', () => {
    const weakRv = withConditions({ rv: { inward: 0.3, lengthwise: 0.25 } });
    expect(tapse(weakRv)).toBeLessThanOrEqual(12);
    expect(rvEf(weakRv)).toBeLessThan(0.35);
    const lvEf = (c = REST_STATE.conditions) => 1 - volume('lv-cavity', heartState({ cardiac: END_SYSTOLE, conditions: c })) / volume('lv-cavity', REST_STATE);
    expect(lvEf(weakRv)).toBeCloseTo(lvEf(), 2);
    expect(tapse(withConditions({ lv: { inward: 0.35, lengthwise: 0.5 } }))).toBeGreaterThan(17);
    // inward alone leaves the ring's descent nearly as it is
    expect(Math.abs(tapse(withConditions({ rv: { inward: 0.3 } })) - tapse())).toBeLessThan(2);
  });

  it('is larger or smaller at rest by its size setting, and stays a valid shape', () => {
    const at = (size: number) => volume('rv-cavity', heartState({ conditions: withConditions({ rv: { size } }) }));
    expect(at(1.5)).toBeGreaterThan(1.3 * at(1));
    expect(at(0.7)).toBeLessThan(0.8 * at(1));
  });
});

describe('the atria', () => {
  it.each(['la-cavity', 'ra-cavity'])('%s fills while the ventricles empty, and empties in early diastole and with the kick', (id) => {
    const v = (cardiac: number) => volume(id, heartState({ cardiac }));
    expect(v(END_SYSTOLE)).toBeGreaterThan(1.25 * v(0));
    expect(v(0.65)).toBeLessThan(v(END_SYSTOLE) - 0.6 * (v(END_SYSTOLE) - v(0)));
    expect(v(0.99)).toBeLessThan(v(0.78));
  });
});

describe('valve timing', () => {
  const lv = beat.map((s) => volume('lv-cavity', s));
  const total = lv[0]! - Math.min(...lv);
  /** Change of the LV's volume from this phase to the next, as a share of the stroke. */
  const change = (i: number): number => (lv[(i + 1) % PHASES]! - lv[i]!) / total;

  it('never has a way in and a way out open at once', () => {
    for (let i = 1; i < 400; i++) expect(Math.min(avOpening(i / 400), semilunarOpening(i / 400)), `${i / 400}`).toBeLessThan(0.02);
  });

  it('blood leaves only through open semilunar valves and enters only through open AV valves', () => {
    beat.forEach(({ cardiac }, i) => {
      if (change(i) < -0.03) expect(semilunarOpening(cardiac + 0.5 / PHASES), `out at ${cardiac}`).toBeGreaterThan(0.1);
      if (change(i) > 0.03) expect(avOpening(cardiac + 0.5 / PHASES), `in at ${cardiac}`).toBeGreaterThan(0.1);
    });
  });

  it('has all four shut for a moment before ejection and before filling, while the volume holds', () => {
    for (const c of [0.045, 0.4]) {
      expect(avOpening(c)).toBe(0);
      expect(semilunarOpening(c)).toBe(0);
    }
    const v = (c: number) => volume('lv-cavity', heartState({ cardiac: c }));
    expect(Math.abs(v(EJECTION_START) - v(0)) / total).toBeLessThan(0.05);
    expect(Math.abs(v(FILLING_START) - v(END_SYSTOLE)) / total).toBeLessThan(0.05);
  });

  it('is open for about a third of the beat to the aorta, wide open in early filling and for the atrial kick, half shut between', () => {
    const open = beat.filter((s) => semilunarOpening(s.cardiac) > 0.5).length / PHASES;
    expect(open).toBeGreaterThan(0.2);
    expect(open).toBeLessThan(0.35);
    expect(avOpening(0.52)).toBeGreaterThan(0.85);
    expect(avOpening(0.93)).toBeGreaterThan(0.9);
    expect(avOpening(0.74)).toBeLessThan(0.7);
    expect(avOpening(0.74)).toBeGreaterThan(0.3);
  });

  it('the leaflets do it: the free edges of the aortic cusps part, and the mitral leaflets meet', () => {
    /** Clear width round a valve's middle, looking along the flow, mm. */
    const clear = (id: string, s: HeartState, centre: Vec3, axis: Vec3): number =>
      Math.min(...vertices(get(model.parts(s), id)).map((p) => {
        const d = sub(p, centre);
        return Math.hypot(...sub(d, scale(axis, dot(d, axis))));
      }));
    const mid = (s: HeartState) => vertexCentroid(get(model.parts(s), 'aortic-valve').mesh);
    // the aorta leaves the LV upwards, to the right and forwards here
    const flow = normalize([-5, -4, 18]);
    const ejecting = heartState({ cardiac: 0.2 });
    expect(clear('aortic-valve', ejecting, mid(ejecting), flow)).toBeGreaterThan(5);
    expect(clear('aortic-valve', heartState({ cardiac: 0.6 }), mid(heartState({ cardiac: 0.6 })), flow)).toBeLessThan(2);
    const gap = (s: HeartState): number => {
      const [a, p] = ['mitral-anterior-leaflet', 'mitral-posterior-leaflet'].map((id) => vertices(get(model.parts(s), id)));
      const edge = (v: Vec3[]) => [...v].sort((x, y) => along(y) - along(x)).slice(0, 12);
      return Math.min(...edge(a!).flatMap((x) => edge(p!).map((y) => dist(x, y))));
    };
    expect(gap(ejecting)).toBeLessThan(2);
    expect(gap(heartState({ cardiac: 0.52 }))).toBeGreaterThan(5);
  });

  it('every leaflet stays in the blood it sits in, at every phase', () => {
    for (const s of beat.filter((_, i) => i % 4 === 1)) {
      const parts = model.parts(s);
      for (const p of parts.filter((x) => /leaflet|valve/.test(x.id))) {
        const host = get(parts, p.inside!).mesh;
        expect(vertices(p).filter((v) => !pointInMesh(v, host)).length, `${p.id} at ${s.cardiac}`).toBe(0);
      }
    }
  }, 30_000);
});

describe('the papillary muscles', () => {
  const ids = ['papillary-anterolateral', 'papillary-posteromedial'];
  it('keep their bulk while the cavity shrinks round them, and stay apart', () => {
    for (const id of ids) expect(volume(id, systole) / volume(id, REST_STATE)).toBeCloseTo(1, 1);
    const [a, b] = ids.map((id) => vertices(get(model.parts(systole), id)));
    expect(Math.min(...a!.flatMap((p) => b!.map((q) => dist(p, q))))).toBeGreaterThan(1);
  });
});

describe('the IVC in a breath', () => {
  /** Inner diameter 15 mm from the right atrium, where it is measured, mm. */
  const width = (s: HeartState): number => {
    const mesh = get(model.parts(s), 'ivc-lumen').mesh;
    const m = tissueMotion(s);
    const [c, d] = [IVC_CENTRELINE[1]!, IVC_CENTRELINE[2]!].map((p) => m.toMoved(p)) as [Vec3, Vec3];
    const mid: Vec3 = [(c[0] + 3 * d[0]) / 4, (c[1] + 3 * d[1]) / 4, (c[2] + 3 * d[2]) / 4];
    const across = normalize(cross(normalize(sub(d, c)), [1, 0, 0]));
    const reach = (sign: number): number => {
      let r = 0;
      while (r < 40 && pointInMesh([mid[0] + sign * r * across[0], mid[1] + sign * r * across[1], mid[2] + sign * r * across[2]], mesh)) r += 0.05;
      return r;
    };
    return reach(1) + reach(-1);
  };
  const at = (breathing: number, conditions = REST_STATE.conditions) => width(heartState({ breathing, conditions }));

  it('is of normal size at end-expiration and narrows visibly, but by less than half, on breathing in', () => {
    expect(at(0)).toBeGreaterThan(12);
    expect(at(0)).toBeLessThanOrEqual(21);
    const collapse = 1 - at(0.5) / at(0);
    expect(collapse).toBeGreaterThan(0.25);
    expect(collapse).toBeLessThan(0.5);
    expect(at(0.25)).toBeLessThan(at(0));
    expect(at(0.25)).toBeGreaterThan(at(0.5));
  });

  it('has size and collapse as separate settings', () => {
    const small = withConditions({ ivc: { size: 0.5, collapse: 0.7 } });
    expect(at(0, small)).toBeLessThanOrEqual(10);
    expect(1 - at(0.5, small) / at(0, small)).toBeGreaterThan(0.5);
    expect(at(0, withConditions({ ivc: { collapse: 0.7 } }))).toBeCloseTo(at(0), 1);
  });

  it('moves nothing else: breathing leaves every other part the very same mesh', () => {
    const out = model.parts(heartState({ cardiac: 0.2 }));
    const into = model.parts(heartState({ cardiac: 0.2, breathing: 0.5 }));
    expect(into.filter((p, i) => p.mesh !== out[i]!.mesh).map((p) => p.id)).toEqual(['ivc-wall', 'ivc-lumen']);
  });
});

it('the aortic root moves with the heart, and the arch does not', () => {
  const m = tissueMotion(systole);
  expect(dist(m.toMoved(AORTIC_VALVE), AORTIC_VALVE)).toBeGreaterThan(5);
  expect(dist(m.toMoved([2, 92, 172]), [2, 92, 172])).toBeLessThan(0.01);
});
