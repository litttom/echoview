import { describe, expect, it } from 'vitest';
import { REST_STATE, heartState } from '../../src/core';
import { buildHeartModel, createHeartModel, tissueMotion, type StatePart } from '../../src/anatomy';

/** A state part that takes the place of a part of the rest heart (K1): how leaflets will hinge and fluid push the pericardium out. */

const rest = buildHeartModel();
const leaflet = rest.find((p) => p.id === 'mitral-anterior-leaflet')!;
const about = { id: leaflet.id, label: leaflet.label, colour: leaflet.colour, kind: leaflet.kind, inside: 'lv-cavity' };
const shifted = (dx: number) => ({ indices: leaflet.mesh.indices, positions: Float32Array.from(leaflet.mesh.positions, (v, i) => (i % 3 === 0 ? v + dx : v)) });
const hinged: StatePart = { ...about, paintAfter: 'iv-septum', follows: ['cardiac'], presentIn: () => true, mesh: (s) => shifted(s.cardiac) };
const at = (m: ReturnType<typeof createHeartModel>, cardiac: number) => m.parts(heartState({ cardiac })).find((p) => p.id === leaflet.id)!;

describe('a state part with the id of an existing part', () => {
  const model = createHeartModel(rest, { stateParts: [hinged] });

  it('takes its place in the painting order and moves with the tissue round it', () => {
    expect(model.parts(heartState({ cardiac: 0.2 })).map((p) => p.id)).toEqual(rest.map((p) => p.id));
    const p = shifted(0.2).positions;
    const want = tissueMotion(heartState({ cardiac: 0.2 })).toMoved([p[0]!, p[1]!, p[2]!]);
    const got = at(model, 0.2).mesh.positions;
    want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 3));
  });

  it('is built for each phase, once', () => {
    expect(at(model, 0.2).mesh).toBe(at(model, 0.2).mesh);
    expect(at(model, 0.3).mesh).not.toBe(at(model, 0.2).mesh);
  });

  it('leaves the rest state alone', () => {
    expect(model.parts(REST_STATE)).toBe(rest);
  });

  it('must keep the vertices, or the 3D scene could not play it', () => {
    const wrong = createHeartModel(rest, { stateParts: [{ ...hinged, mesh: () => rest[0]!.mesh }] });
    expect(() => at(wrong, 0.2)).toThrow(/must keep its/);
  });
});
