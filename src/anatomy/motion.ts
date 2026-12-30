/**
 * How tissue moves (plan step K1, v2 §4 decision 3): one smooth field that
 * carries every point of the rest heart (`REST_STATE`) to where it is in a
 * given state, and back. Meshes, cut faces and the grain of the image all
 * travel by the same field, so neighbours never part and nothing leaks.
 *
 * Works in the cardiac frame round the LV: t along the long axis (base to
 * apex), r and θ about the LV's own centre line.
 * - Lengthwise: the base slides towards a still apex; the muscle between them
 *   shortens evenly, the atria are stretched. Fades out away from the LV.
 * - Inward: the endocardium moves in by a share of its radius, blood with it.
 *   The wall keeps its volume, so it thickens by itself.
 * So far only the LV beats. R2 adds the RV, the atria and the breathing IVC
 * to this field, P3 the resting sizes; valve leaflets, which hinge, are state
 * parts (`StatePart` in `model.ts`).
 */
import { END_SYSTOLE, add, dot, scale, sub, type HeartState, type Vec3 } from '../core';
import { LV_FRAME, LV_LENGTH_ENDO, lvCentre, lvEndo, lvEpi } from './heart';
import { smoothstep } from './mesh';

/** Normal shortening of the LV's internal radius at mid-ventricle, and travel of the mitral ring, mm. */
const LV_INWARD = 0.32;
const LV_LENGTHWISE_MM = 14;
/** The LV stops moving its surroundings this far outside its outer surface, mm. */
const REACH_MM = 45;
/** Behind this (towards the atrial roofs) nothing slides lengthwise, mm along the axis. */
const ROOF_T = -40;

/** Where the shortening sits along the LV: fades in from the base over `IN` mm, out from `OUT` to `END`. */
const IN = 10;
const OUT = 72;
const END = LV_LENGTH_ENDO + 6;
/** ∫ smoothstep(0, 1) from 0 to x. */
const ramp = (x: number): number => x * x * x * (1 - x / 2);
const SHORTENING_MM = END - OUT - (END - OUT) / 2 + OUT - IN / 2;
const shorteningTo = (t: number): number => {
  if (t <= 0) return 0;
  const up = t < IN ? IN * ramp(t / IN) : t - IN / 2;
  if (t <= OUT) return up;
  const w = END - OUT;
  return up - w * ramp(Math.min(1, (t - OUT) / w)) - Math.max(0, t - END);
};
const shorteningAt = (t: number): number => smoothstep(0, IN, t) * (1 - smoothstep(OUT, END, t)) / SHORTENING_MM;
/** Share of the ring's travel at axial t: 1 at the base, 0 at the apex and at the atrial roofs. */
const slide = (t: number): number => (t < 0 ? smoothstep(ROOF_T, -6, t) : 1 - shorteningTo(t) / SHORTENING_MM);
/** Share of the inward contraction at axial t: the fibrous base narrows less than the muscle below it. */
const squeeze = (t: number): number => smoothstep(-14, 18, t);
/** 1 on the LV, 0 from `REACH_MM` outside it. */
const near = (outside: number): number => 1 - smoothstep(0, REACH_MM, outside);

/** How contracted the ventricles are at a cardiac phase: 0 at end-diastole, 1 at end-systole. */
export function contractionAt(cardiac: number): number {
  if (cardiac <= END_SYSTOLE) return (1 - Math.cos((Math.PI * cardiac) / END_SYSTOLE)) / 2;
  // early filling, a pause, then the atrial kick
  return 1 - 0.8 * smoothstep(END_SYSTOLE, 0.65, cardiac) - 0.2 * smoothstep(0.82, 1, cardiac);
}

export interface TissueMotion {
  /** Whether anything moves at all in this state. */
  readonly moves: boolean;
  /** Where the tissue at `p` in the rest heart is in this state (patient mm). Points that stay come back as given. */
  toMoved(p: Vec3): Vec3;
  /** The rest tissue that is at `q` in this state: the inverse of `toMoved`. */
  toRest(q: Vec3): Vec3;
}

const STILL: TissueMotion = Object.freeze({ moves: false, toMoved: (p: Vec3) => p, toRest: (q: Vec3) => q });

/** The motion from the rest heart to `state`. */
export function tissueMotion(state: HeartState): TissueMotion {
  const { lv } = state.conditions;
  const beat = contractionAt(state.cardiac);
  const inward = LV_INWARD * lv.inward * beat;
  const travel = LV_LENGTHWISE_MM * lv.lengthwise * beat;
  if (inward === 0 && travel === 0) return STILL;

  const { origin, axis, u, v } = LV_FRAME;
  const point = (t: number, a: number, b: number): Vec3 => add(origin, add(scale(axis, t), add(scale(u, a), scale(v, b))));

  /** The section at rest position t, direction θ: endo- and epicardial radius, at rest and moved. */
  const section = (t: number, th: number) => {
    const endo = lvEndo(t, th);
    const epi = Math.max(endo, lvEpi(t, th));
    const k = 1 - inward * squeeze(t);
    const thin = 1 - travel * shorteningAt(t); // lengthwise stretch of the muscle
    const endoTo = k * endo;
    const epiTo = Math.sqrt(endoTo * endoTo + (epi * epi - endo * endo) / thin);
    return { endo, epi, k, thin, endoTo, epiTo };
  };

  return {
    moves: true,
    toMoved(p) {
      const d = sub(p, origin);
      const t = dot(d, axis);
      const [ca, cb] = lvCentre(t);
      const a = dot(d, u) - ca;
      const b = dot(d, v) - cb;
      const r = Math.hypot(a, b);
      const s = section(t, Math.atan2(b, a));
      const outside = Math.max(0, r - s.epi);
      if (outside >= REACH_MM) return p;
      const rTo =
        r <= s.endo ? s.k * r
        : r <= s.epi ? Math.sqrt(s.endoTo * s.endoTo + (r * r - s.endo * s.endo) / s.thin)
        : r + (s.epiTo - s.epi) * near(outside);
      const tTo = t + travel * slide(t) * near(outside);
      if (tTo === t && rTo === r) return p;
      const k = r > 0 ? rTo / r : 1;
      return point(tTo, ca + a * k, cb + b * k);
    },
    toRest(q) {
      const d = sub(q, origin);
      const tTo = dot(d, axis);
      const qa = dot(d, u);
      const qb = dot(d, v);
      /** The rest radius if the tissue came from axial t, and how far that guess misses `tTo`. */
      const from = (t: number) => {
        const [ca, cb] = lvCentre(t);
        const a = qa - ca;
        const b = qb - cb;
        const rTo = Math.hypot(a, b);
        const s = section(t, Math.atan2(b, a));
        let r: number;
        if (rTo <= s.endoTo) r = rTo / s.k;
        else if (rTo <= s.epiTo) r = Math.sqrt(s.endo * s.endo + s.thin * (rTo * rTo - s.endoTo * s.endoTo));
        else {
          r = rTo;
          for (let i = 0; i < 12; i++) r = rTo - (s.epiTo - s.epi) * near(Math.max(0, r - s.epi));
        }
        const k = rTo > 0 ? r / rTo : 1;
        return { a: ca + a * k, b: cb + b * k, miss: t + travel * slide(t) * near(Math.max(0, r - s.epi)) - tTo };
      };
      // the tissue came from at most `travel` nearer the base: close in on it from both ends
      let lo = tTo - travel;
      let hi = tTo;
      let missLo = from(lo).miss;
      let missHi = from(hi).miss;
      let t = hi;
      let at = from(t);
      for (let i = 0; i < 40 && Math.abs(at.miss) > 1e-3 && hi - lo > 1e-6; i++) {
        const guess = lo - (missLo * (hi - lo)) / (missHi - missLo);
        // every third step halves the bracket, so a bent curve cannot stall it
        t = i % 3 === 2 || !(guess > lo && guess < hi) ? (lo + hi) / 2 : guess;
        at = from(t);
        if (at.miss < 0) {
          lo = t;
          missLo = at.miss;
        } else {
          hi = t;
          missHi = at.miss;
        }
      }
      return point(t, at.a, at.b);
    },
  };
}
