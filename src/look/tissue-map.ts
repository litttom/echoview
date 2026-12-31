import { tissueMotion } from '../anatomy';
import { conditionsKey, isRest, type HeartState, type ScanPlane, type SectorSettings, type Vec3 } from '../core';

/**
 * Where the tissue in the image was in the rest heart (plan v2, step R4), so
 * the grain can travel with the muscle: the shift from each point of the
 * sector back to its rest position, on a coarse grid the shader interpolates.
 * The motion is smooth, so the grid is within a small part of a grain of it.
 */
/** Grid points along the beam and across the sector, from edge to edge. */
export const SHIFT_SAMPLES = 49;
export const SHIFT_BEAMS = 49;

export type TissueMap = Float32Array<ArrayBuffer>;

/**
 * RGBA per grid point: the shift (mm, patient frame) to the rest position;
 * one row per direction (left edge of the image first), probe first along it.
 */
export function tissueMap(plane: ScanPlane, s: SectorSettings, state: HeartState): TissueMap {
  const out = new Float32Array(4 * SHIFT_SAMPLES * SHIFT_BEAMS);
  const { moves, toRest } = tissueMotion(state);
  if (!moves) return out;
  const { origin: o, lateral: l, depth: d } = plane;
  for (let j = 0, k = 0; j < SHIFT_BEAMS; j++) {
    const angle = ((s.angleDeg * Math.PI) / 180) * (j / (SHIFT_BEAMS - 1) - 0.5);
    for (let i = 0; i < SHIFT_SAMPLES; i++, k += 4) {
      const r = (i * s.depthMm) / (SHIFT_SAMPLES - 1);
      const x = r * Math.sin(angle);
      const y = r * Math.cos(angle);
      const p: Vec3 = [o[0] + x * l[0] + y * d[0], o[1] + x * l[1] + y * d[1], o[2] + x * l[2] + y * d[2]];
      const q = toRest(p);
      out[k] = q[0] - p[0];
      out[k + 1] = q[1] - p[1];
      out[k + 2] = q[2] - p[2];
    }
  }
  return out;
}

/** Most maps kept: a loop of several beats in one breath. About 40 kB each. */
const KEEP = 128;

/** `tissueMap`, remembering the phases of the beat at the current scan plane. `undefined` for the rest heart. */
export function tissueMaps(): (plane: ScanPlane, s: SectorSettings, state: HeartState | undefined) => TissueMap | undefined {
  let at = '';
  const maps = new Map<string, TissueMap>();
  return (plane, s, state) => {
    if (!state || isRest(state)) return undefined;
    const here = [plane.origin, plane.lateral, plane.depth, s.angleDeg, s.depthMm].join();
    if (here !== at || maps.size >= KEEP) maps.clear();
    at = here;
    const phase = `${state.cardiac}|${state.breathing}|${conditionsKey(state.conditions)}`;
    let map = maps.get(phase);
    if (!map) maps.set(phase, (map = tissueMap(plane, s, state)));
    return map;
  };
}
