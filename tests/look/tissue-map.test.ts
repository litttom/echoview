import { describe, expect, it } from 'vitest';
import { tissueMotion } from '../../src/anatomy';
import { DEFAULT_SECTOR, END_SYSTOLE, REST_STATE, heartState, planeFromPose, withConditions, type ScanPlane, type Vec3 } from '../../src/core';
import { LOOK } from '../../src/look/strengths';
import { SHIFT_BEAMS, SHIFT_SAMPLES, tissueMap, tissueMaps, type TissueMap } from '../../src/look/tissue-map';
import { viewPreset, type ViewId } from '../../src/views';

const sector = DEFAULT_SECTOR;
const planeOf = (id: ViewId): ScanPlane => planeFromPose(viewPreset(id).pose);

/** What the shader reads off the map between its grid points: angle and depth as shares of the sector, 0..1. */
function shiftAt(map: TissueMap, u: number, v: number): Vec3 {
  const x = u * (SHIFT_SAMPLES - 1);
  const y = v * (SHIFT_BEAMS - 1);
  const i = Math.min(SHIFT_SAMPLES - 2, Math.floor(x));
  const j = Math.min(SHIFT_BEAMS - 2, Math.floor(y));
  const at = (a: number, b: number, c: number): number => map[4 * (b * SHIFT_SAMPLES + a) + c]!;
  const mix = (c: number): number =>
    (at(i, j, c) * (1 - x + i) + at(i + 1, j, c) * (x - i)) * (1 - y + j) + (at(i, j + 1, c) * (1 - x + i) + at(i + 1, j + 1, c) * (x - i)) * (y - j);
  return [mix(0), mix(1), mix(2)];
}

describe('where the grain comes from (plan v2, R4)', () => {
  it.each(['a4c', 'plax', 'psax-mv', 'psax-pm', 'subcostal-4c'] as const)('%s: the map leads back to the rest tissue, well within a grain', (id) => {
    const plane = planeOf(id);
    const state = heartState({ cardiac: END_SYSTOLE });
    const map = tissueMap(plane, sector, state);
    const { toRest } = tissueMotion(state);
    const misses: number[] = [];
    let furthest = 0;
    for (let a = 0.5; a < 60; a++) {
      for (let b = 0.5; b < 60; b++) {
        const angle = ((sector.angleDeg * Math.PI) / 180) * (b / 60 - 0.5);
        const r = (a / 60) * sector.depthMm;
        const p = plane.origin.map((o, c) => o + r * (Math.sin(angle) * plane.lateral[c]! + Math.cos(angle) * plane.depth[c]!)) as unknown as Vec3;
        const q = toRest(p);
        const s = shiftAt(map, a / 60, b / 60);
        misses.push(Math.hypot(p[0] + s[0] - q[0], p[1] + s[1] - q[1], p[2] + s[2] - q[2]));
        furthest = Math.max(furthest, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
      }
    }
    misses.sort((x, y) => x - y);
    expect(furthest).toBeGreaterThan(8); // there is something to follow
    expect(misses[Math.floor(0.95 * misses.length)]).toBeLessThan(LOOK.grainMm / 2);
    expect(misses.at(-1)).toBeLessThan(3 * LOOK.grainMm); // at the kink where wall and blood meet
  });

  it('nothing is shifted in the rest heart, or where nothing contracts', () => {
    const maps = tissueMaps();
    expect(maps(planeOf('a4c'), sector, undefined)).toBeUndefined();
    expect(maps(planeOf('a4c'), sector, REST_STATE)).toBeUndefined();
    const still = heartState({ cardiac: END_SYSTOLE, conditions: withConditions({ lv: { inward: 0, lengthwise: 0 }, rv: { inward: 0, lengthwise: 0 } }) });
    if (!tissueMotion(still).moves) expect(tissueMap(planeOf('a4c'), sector, still).every((x) => x === 0)).toBe(true);
  });

  it('keeps the phases of a beat for one plane, and never mixes planes, sectors or conditions', () => {
    const maps = tissueMaps();
    const early = heartState({ cardiac: 0.1 });
    const late = heartState({ cardiac: END_SYSTOLE });
    const a = maps(planeOf('a4c'), sector, late);
    maps(planeOf('a4c'), sector, early);
    expect(maps(planeOf('a4c'), sector, heartState({ cardiac: END_SYSTOLE }))).toBe(a);
    const weak = heartState({ cardiac: END_SYSTOLE, conditions: withConditions({ lv: { inward: 0.4 } }) });
    expect(maps(planeOf('a4c'), sector, weak)).toEqual(tissueMap(planeOf('a4c'), sector, weak));
    expect(maps(planeOf('a4c'), sector, weak)).not.toEqual(a);
    expect(maps(planeOf('plax'), sector, late)).toEqual(tissueMap(planeOf('plax'), sector, late));
    const deep = { ...sector, depthMm: 200 };
    expect(maps(planeOf('plax'), deep, late)).toEqual(tissueMap(planeOf('plax'), deep, late));
  });
});
