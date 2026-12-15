import { add, normalize, poseFromAngles, scale, sub, type ProbePose, type Vec3 } from '../core';
import { MITRAL_CENTRE } from '../anatomy';

/**
 * The probe pose the scene starts with until view presets (A2) and probe
 * controls (B4) drive it: a left parasternal window (3rd-4th intercostal
 * space, about 30 mm left of the midline) on the A1 chest's skin, the beam
 * aimed at the mitral valve and the index marker towards the right shoulder
 * (rotation -60°, src/core convention). A C0 `ProbePose`; nothing here is
 * tuned to match a standard view.
 */
export const DEMO_PROBE_POSITION: Vec3 = [30, 2, 60];

export const DEMO_POSE: ProbePose = poseFromAngles(
  DEMO_PROBE_POSITION,
  normalize(sub(MITRAL_CENTRE, DEMO_PROBE_POSITION)),
  -60,
);

/** A point along a pose's beam, mm from the apex (for tests and camera framing). */
export function alongBeam(pose: ProbePose, mm: number): Vec3 {
  return add(pose.position, scale(pose.beam, mm));
}
