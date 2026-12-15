/**
 * The debug page's pose controls, kept in the URL hash so a slice can be
 * shared as a link (`#x=..&y=..&...`).
 */
import { poseFromAngles, type ProbePose } from '../src/core';

export interface DebugView {
  /** Probe position (sector apex), patient frame, mm. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Beam direction: 0/0 = straight posterior; + azimuth turns it to the patient's left, + elevation to the head. Degrees. */
  readonly azimuth: number;
  readonly elevation: number;
  /** Index-marker rotation, `poseFromAngles` convention: 0 = head, + clockwise looking along the beam. Degrees. */
  readonly rotation: number;
  /** Which parts to slice: `demo` (test solids) or `anatomy` (src/anatomy, once A1 lands). */
  readonly source: string;
}

export const DEFAULT_VIEW: DebugView = Object.freeze({ x: 10, y: 0, z: 40, azimuth: 0, elevation: 0, rotation: 90, source: 'demo' });

const NUMBERS = ['x', 'y', 'z', 'azimuth', 'elevation', 'rotation'] as const;

/** Elevation is kept inside ±85° so the beam never runs along the head-foot axis. */
export const MAX_ELEVATION = 85;

export function poseOfView(v: DebugView): ProbePose {
  const az = (v.azimuth * Math.PI) / 180;
  const el = (Math.max(-MAX_ELEVATION, Math.min(MAX_ELEVATION, v.elevation)) * Math.PI) / 180;
  const beam = [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)] as const;
  return poseFromAngles([v.x, v.y, v.z], beam, v.rotation);
}

export function viewToHash(v: DebugView): string {
  const q = new URLSearchParams();
  for (const k of NUMBERS) q.set(k, String(v[k]));
  q.set('source', v.source);
  return `#${q.toString()}`;
}

/** Reads a hash written by `viewToHash`; missing or unreadable values keep their defaults. */
export function viewFromHash(hash: string): DebugView {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const out: Record<string, number | string> = { ...DEFAULT_VIEW };
  for (const k of NUMBERS) {
    const raw = q.get(k);
    const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
    if (Number.isFinite(n)) out[k] = n;
  }
  const src = q.get('source');
  if (src) out.source = src;
  return out as unknown as DebugView;
}
