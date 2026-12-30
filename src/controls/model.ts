import {
  add, cross, dot, makePose, norm, normalize, rockPose, rotateAboutAxis, rotatePose, scale, sub, tiltPose,
  type ProbePose, type Vec3,
} from '../core';
import type { EchoWindow, ViewId, ViewPreset } from '../views';
import { nearestView } from './nearest';
import { carryPose, MAX_LEAN_DEG, type Skin, type SkinFrame } from './skin';

/**
 * The probe controls' state (plan step B4), as pure data, and the only owner
 * of the probe pose (version 2, step H1): sliders, buttons and touch all go
 * through the setters below.
 *
 * The probe sits anywhere on the chest skin (`position`). How it is held is
 * measured from a *home*, a standard view's pose, by three controls:
 *
 * - `tiltDeg` (vertical slider): fan the home plane through itself, about the
 *   home marker (`tiltPose`; + tips the beam towards the plane normal).
 * - `rockDeg` (angle buttons): angle the beam within the home plane
 *   (`rockPose`; + towards the marker side).
 * - `rotationDeg` (horizontal slider): the index-marker rotation, in the
 *   `poseFromAngles` convention of the home preset (0 = marker towards the
 *   head, + = clockwise looking along the beam). The probe turns about its
 *   current (fanned) beam by `rotationDeg - home.rotationDeg` (`rotatePose`),
 *   so the number is exactly the `poseFromAngles` rotation while tilt and
 *   rock are 0, and changing it never moves the beam. Tilt and rock never
 *   turn the marker about the beam: they are pure `tiltPose` / `rockPose`.
 *
 * Away from the home's own place they are measured from the home's hold carried
 * there over the skin (`zero`), so sliding alone moves no slider. With tilt
 * and rock at 0 and rotation at the home's `rotationDeg`, the probe is held as
 * in the home view. All pose maths are `src/core`'s.
 *
 * Window and view buttons choose the home, and every move by touch (`slideTo`,
 * `turnBy`, `leanBy`) re-homes to the nearest standard view; that changes the
 * numbers, never the pose. A slider or the angle buttons keep the home, so the
 * number she sets is the number that stays and the other two do not move.
 *
 * With a `Skin` the probe stays on it: `slideTo` puts the face on the skin and
 * carries the hold along (same angle to the skin, same turn towards the head),
 * and no control leans the probe further than `MAX_LEAN_DEG` from upright, so
 * its handle stays out of the chest.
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
  /** The window the probe is at: the one of the standard view whose place is closest. */
  readonly window: EchoWindow;
  /** The preset the tilt and rock are measured from. */
  readonly home: ControlPreset;
  readonly rotationDeg: number;
  readonly tiltDeg: number;
  readonly rockDeg: number;
  /** The home's hold at the place where the probe is now; the angles are measured from it. */
  readonly zero: ProbePose;
}

/** The probe pose a control state stands for: home, tilted, rocked, then turned about the beam, at the probe's place. */
export function poseOfState(s: ControlState): ProbePose {
  const fanned = rockPose(tiltPose(s.zero, s.tiltDeg), s.rockDeg);
  return rotatePose(fanned, s.rotationDeg - s.home.rotationDeg);
}

/** The state that stands for `pose` measured from `home`, whose hold there is `zero`: the inverse of `poseOfState`. */
export function stateFrom(home: ControlPreset, zero: ProbePose, pose: ProbePose): ControlState {
  const rock = Math.asin(clamp(dot(pose.beam, zero.marker), -1, 1)) * DEG;
  const tilt = Math.atan2(dot(pose.beam, cross(zero.marker, zero.beam)), dot(pose.beam, zero.beam)) * DEG;
  const fanned = rockPose(tiltPose(zero, tilt), rock);
  const turn = Math.atan2(dot(cross(fanned.marker, pose.marker), pose.beam), dot(fanned.marker, pose.marker)) * DEG;
  return { window: home.window, home, rotationDeg: wrapDeg(home.rotationDeg + turn), tiltDeg: tilt + 0, rockDeg: rock + 0, zero };
}

/** The window whose standard views' places come closest to `position`. */
export function windowAt(position: Vec3, presets: readonly ControlPreset[]): EchoWindow | undefined {
  let best: ControlPreset | undefined;
  const away = (p: ControlPreset): number => norm(sub(position, p.pose.position));
  for (const p of presets) if (!best || away(p) < away(best)) best = p;
  return best?.window;
}

/** A control's range now: its usual one, or up to where touch has already taken it. */
export function reach(r: { readonly min: number; readonly max: number }, now: number): { min: number; max: number } {
  return { min: Math.min(r.min, Math.floor(now)), max: Math.max(r.max, Math.ceil(now)) };
}

/** The state at a preset: its window, its pose, tilt and rock 0. */
export function stateAtPreset(home: ControlPreset): ControlState {
  return { window: home.window, home, rotationDeg: wrapDeg(home.rotationDeg), tiltDeg: 0, rockDeg: 0, zero: home.pose };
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

const DEG = 180 / Math.PI;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * The probe controls as a small state machine over `ControlState`. Setters
 * return `false` (and change nothing) for an unknown window or a slide without
 * a skin. Without a `skin` (pose maths alone) the angles are free; the
 * app always passes one.
 */
export class ProbeControlModel {
  private s: ControlState;
  private p: ProbePose;
  private readonly homes: ReadonlyMap<EchoWindow, ControlPreset>;
  /** The skin's frame at each preset's place. */
  private readonly frames: ReadonlyMap<ControlPreset, SkinFrame>;

  constructor(
    private readonly presets: readonly ControlPreset[],
    start: ViewId | ControlPreset = presets[0]?.id ?? 'plax',
    private readonly skin: Skin | null = null,
  ) {
    this.homes = windowHomes(presets);
    this.frames = new Map(skin ? presets.map((v) => [v, skin.frame(v.pose.position)]) : []);
    const home = typeof start === 'string' ? this.preset(start) : start;
    this.s = stateAtPreset(home);
    this.p = poseOfState(this.s);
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
    const r = reach(RANGES.tilt, this.s.tiltDeg);
    return this.towards('tiltDeg', clamp(Math.round(deg), r.min, r.max));
  }

  setRock(deg: number): boolean {
    const r = reach(RANGES.rock, this.s.rockDeg);
    return this.towards('rockDeg', clamp(Math.round(deg), r.min, r.max));
  }

  /** Step the rock (angle) by `steps` × `RANGES.rock.step`. */
  stepRock(steps: number): boolean {
    return this.setRock(this.s.rockDeg + steps * RANGES.rock.step);
  }

  /**
   * Slide the probe over the skin to the skin point for `to` (any point in
   * space). The hold goes with it, so the way there does not matter.
   */
  slideTo(to: Vec3): boolean {
    if (!this.skin) return false;
    const position = this.skin.at(to, this.p.position);
    return this.rehome(carryPose(this.p, this.skin.frame(this.p.position), this.skin.frame(position), position));
  }

  /** Turn the probe about its beam by `deg` more (+ = clockwise looking along the beam). */
  turnBy(deg: number): boolean {
    return this.rehome(rotatePose(this.p, deg));
  }

  /**
   * Lean the probe about its face: `turn` is a rotation vector (axis × degrees,
   * patient frame). Only its part across the beam counts, so leaning never
   * turns the probe about its beam. At the lean limit it moves along the limit.
   */
  leanBy(turn: Vec3): boolean {
    const { beam, marker, position } = this.p;
    const across = sub(turn, scale(beam, dot(turn, beam)));
    const deg = norm(across);
    if (deg < 1e-9) return true;
    const wanted = this.keepOut(rotateAboutAxis(beam, normalize(across), deg), position);
    const axis = cross(beam, wanted);
    const angle = Math.atan2(norm(axis), dot(beam, wanted)) * DEG;
    if (angle < 1e-9) return true;
    return this.rehome(makePose(position, wanted, rotateAboutAxis(marker, normalize(axis), angle)));
  }

  /** How far the probe leans from upright on the skin, degrees; 0 without a skin. */
  leanDeg(pose: ProbePose = this.p): number {
    if (!this.skin) return 0;
    return Math.acos(clamp(-dot(pose.beam, this.skin.frame(pose.position).out), -1, 1)) * DEG;
  }

  /** `beam`, or the nearest beam within the lean limit. */
  private keepOut(beam: Vec3, position: Vec3): Vec3 {
    if (!this.skin) return beam;
    const inwards = scale(this.skin.frame(position).out, -1);
    if (dot(beam, inwards) >= Math.cos(MAX_LEAN_DEG / DEG)) return beam;
    const along = normalize(sub(beam, scale(inwards, dot(beam, inwards))));
    return add(scale(inwards, Math.cos(MAX_LEAN_DEG / DEG)), scale(along, Math.sin(MAX_LEAN_DEG / DEG)));
  }

  /** Move one angle to `to`, stopping at the last whole degree before the lean limit. */
  private towards(key: 'tiltDeg' | 'rockDeg', to: number): boolean {
    let ok = this.s;
    if (!this.skin) return this.apply({ ...ok, [key]: to });
    const inwards = scale(this.skin.frame(ok.zero.position).out, -1);
    const least = Math.cos(MAX_LEAN_DEG / DEG) - 1e-9;
    const way = Math.sign(to - ok[key]);
    for (let v = way > 0 ? Math.floor(ok[key]) + 1 : Math.ceil(ok[key]) - 1; way * (to - v) >= 0 && way !== 0; v += way) {
      const next = { ...this.s, [key]: v };
      if (dot(poseOfState(next).beam, inwards) < least) break;
      ok = next;
    }
    return this.apply(ok);
  }

  /** Take `pose`, measured from the nearest standard view. */
  private rehome(pose: ProbePose): boolean {
    const home = nearestView(pose, this.presets)?.preset ?? this.s.home;
    const from = this.frames.get(home);
    const zero =
      this.skin && from && norm(sub(pose.position, home.pose.position)) > 0
        ? carryPose(home.pose, from, this.skin.frame(pose.position), pose.position)
        : home.pose;
    return this.apply({ ...stateFrom(home, zero, pose), window: windowAt(pose.position, this.presets) ?? home.window });
  }

  private preset(id: ViewId): ControlPreset {
    const p = this.presets.find((v) => v.id === id);
    if (!p) throw new Error(`probe controls: no preset ${id}`);
    return p;
  }

  private apply(next: ControlState): boolean {
    this.s = next;
    this.p = poseOfState(next);
    return true;
  }
}
