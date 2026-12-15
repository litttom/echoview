import { poseFromAngles, rockPose, tiltPose, type ProbePose } from '../core';
import type { EchoWindow, ViewId, ViewPreset } from '../views';

/**
 * The probe controls' state (plan step B4), as pure data.
 *
 * The probe sits at one acoustic window. Each window has a *home*: a standard
 * view's pose (by default the first of that window's views, e.g. PLAX for
 * parasternal). The three controls are measured from the home:
 *
 * - `tiltDeg` (vertical slider): fan the home plane through itself, about the
 *   home marker (`tiltPose`; + tips the beam towards the plane normal).
 * - `rockDeg` (angle buttons): angle the beam within the home plane
 *   (`rockPose`; + towards the marker side).
 * - `rotationDeg` (horizontal slider): the index-marker rotation about the
 *   resulting beam, absolute in the `poseFromAngles` convention (0 = marker
 *   towards the head, + = clockwise looking along the beam), the same number
 *   a preset records as its `rotationDeg`. Changing it never moves the beam.
 *
 * With tilt and rock at 0 and rotation at the home's `rotationDeg`, the pose
 * is the home preset's pose. All pose maths are `src/core`'s.
 */

export const WINDOWS: readonly EchoWindow[] = ['parasternal', 'apical', 'subcostal', 'suprasternal'];

/** Short names for the window buttons. */
export const WINDOW_SHORT: Readonly<Record<EchoWindow, string>> = Object.freeze({
  parasternal: 'PS',
  apical: 'AP',
  subcostal: 'SC',
  suprasternal: 'SSN',
});

/** Control ranges, degrees (inclusive). Rotation wraps beyond ±180. */
export const RANGES = Object.freeze({
  rotation: Object.freeze({ min: -180, max: 180, step: 1 }),
  tilt: Object.freeze({ min: -60, max: 60, step: 1 }),
  rock: Object.freeze({ min: -45, max: 45, step: 5 }),
});

/** What the controls need of a view preset. `ViewPreset` satisfies it. */
export type ControlPreset = Pick<ViewPreset, 'id' | 'short' | 'window' | 'pose' | 'rotationDeg'>;

export interface ControlState {
  readonly window: EchoWindow;
  /** The preset the tilt and rock are measured from. */
  readonly home: ControlPreset;
  readonly rotationDeg: number;
  readonly tiltDeg: number;
  readonly rockDeg: number;
}

/** The probe pose a control state stands for, or `null` if no pose has that rotation reference
 *  (the beam within ~2.6° of the head-foot axis, where `poseFromAngles` has no "towards the head"). */
export function poseOfState(s: ControlState): ProbePose | null {
  const fanned = rockPose(tiltPose(s.home.pose, s.tiltDeg), s.rockDeg);
  try {
    return poseFromAngles(s.home.pose.position, fanned.beam, s.rotationDeg);
  } catch {
    return null;
  }
}

/** The state at a preset: its window, its pose, tilt and rock 0. */
export function stateAtPreset(home: ControlPreset): ControlState {
  return { window: home.window, home, rotationDeg: wrapDeg(home.rotationDeg), tiltDeg: 0, rockDeg: 0 };
}

/** The home of each window: its first preset in list order (the presets come in exam order). */
export function windowHomes(presets: readonly ControlPreset[]): ReadonlyMap<EchoWindow, ControlPreset> {
  const homes = new Map<EchoWindow, ControlPreset>();
  for (const p of presets) if (!homes.has(p.window)) homes.set(p.window, p);
  return homes;
}

/** Rotation into [-180, 180]: values already inside are kept (so the slider's end stays put). */
export function wrapDeg(deg: number): number {
  if (deg >= -180 && deg <= 180) return deg + 0; // + 0 turns -0 into 0
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * The probe controls as a small state machine over `ControlState`. Every
 * change that would give no valid pose (see `poseOfState`) is refused: the
 * state stays as it was and the call returns `false`.
 */
export class ProbeControlModel {
  private s: ControlState;
  private p: ProbePose;
  private readonly homes: ReadonlyMap<EchoWindow, ControlPreset>;

  constructor(
    private readonly presets: readonly ControlPreset[],
    start: ViewId | ControlPreset = presets[0]?.id ?? 'plax',
  ) {
    this.homes = windowHomes(presets);
    const home = typeof start === 'string' ? this.preset(start) : start;
    const s = stateAtPreset(home);
    const p = poseOfState(s);
    if (!p) throw new Error(`probe controls: preset ${home.id} gives no pose`);
    this.s = s;
    this.p = p;
  }

  state(): ControlState {
    return this.s;
  }

  pose(): ProbePose {
    return this.p;
  }

  /** The windows that have a home preset, in `WINDOWS` order. */
  windows(): EchoWindow[] {
    return WINDOWS.filter((w) => this.homes.has(w));
  }

  /** Slide the probe to another window: its home pose. */
  setWindow(w: EchoWindow): boolean {
    const home = this.homes.get(w);
    if (!home) return false;
    return this.apply(stateAtPreset(home));
  }

  /** Jump to a standard view (for the view presets row, M1). */
  setPreset(id: ViewId): boolean {
    return this.apply(stateAtPreset(this.preset(id)));
  }

  setRotation(deg: number): boolean {
    return this.apply({ ...this.s, rotationDeg: wrapDeg(Math.round(deg)) });
  }

  setTilt(deg: number): boolean {
    return this.apply({ ...this.s, tiltDeg: clamp(Math.round(deg), RANGES.tilt.min, RANGES.tilt.max) });
  }

  setRock(deg: number): boolean {
    return this.apply({ ...this.s, rockDeg: clamp(Math.round(deg), RANGES.rock.min, RANGES.rock.max) });
  }

  /** Step the rock (angle) by `steps` × `RANGES.rock.step`. */
  stepRock(steps: number): boolean {
    return this.setRock(this.s.rockDeg + steps * RANGES.rock.step);
  }

  private preset(id: ViewId): ControlPreset {
    const p = this.presets.find((v) => v.id === id);
    if (!p) throw new Error(`probe controls: no preset ${id}`);
    return p;
  }

  private apply(next: ControlState): boolean {
    const p = poseOfState(next);
    if (!p) return false;
    this.s = next;
    this.p = p;
    return true;
  }
}
