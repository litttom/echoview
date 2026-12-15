import { dot, norm, sub, type ProbePose, type Vec3 } from '../core';
import type { ControlPreset } from './model';

/**
 * The nearest-standard-view readout (plan step B4), like AngioView's
 * nearest-projection line: which preset the current probe pose is closest to,
 * and by how much it is off.
 *
 * `offDeg` is the larger of the angle between the beams and the angle between
 * the index markers: a pure rotation by 30° is 30° off, a pure tilt by 10° is
 * 10° off. A preset at another window is further by its distance on the skin,
 * counted as `MM_PER_DEG` mm per degree, so the probe's own window wins
 * unless the angles are far closer elsewhere.
 */

export const MM_PER_DEG = 2;

export interface NearestView {
  readonly preset: ControlPreset;
  /** Larger of the beam and marker angles to the preset's pose, degrees. */
  readonly offDeg: number;
  /** Distance between the probe positions, mm. */
  readonly distanceMm: number;
}

const angleDeg = (a: Vec3, b: Vec3): number => (Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) * 180) / Math.PI;

export function compareToPreset(pose: ProbePose, preset: ControlPreset): NearestView {
  const offDeg = Math.max(angleDeg(pose.beam, preset.pose.beam), angleDeg(pose.marker, preset.pose.marker));
  return { preset, offDeg, distanceMm: norm(sub(pose.position, preset.pose.position)) };
}

/** The preset nearest to `pose`, or `null` for an empty list. Ties go to the earlier preset. */
export function nearestView(pose: ProbePose, presets: readonly ControlPreset[]): NearestView | null {
  let best: NearestView | null = null;
  let bestScore = Infinity;
  for (const p of presets) {
    const c = compareToPreset(pose, p);
    const score = c.offDeg + c.distanceMm / MM_PER_DEG;
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

/** Readout text: the preset's short name, and how far off when not on it (rounded degrees). */
export function nearestText(n: NearestView | null): { name: string; off: string } {
  if (!n) return { name: '—', off: '' };
  const off = Math.round(n.offDeg);
  return { name: n.preset.short, off: off === 0 && n.distanceMm < 1 ? 'on view' : `${off}° off` };
}
