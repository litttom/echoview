/**
 * How tissue moves (plan steps K1 and R2, v2 §4 decision 3): one smooth field
 * that carries every point of the rest heart (`REST_STATE`) to where it is in
 * a given state, and back. Meshes, cut faces and the grain of the image all
 * travel by the same field, so neighbours never part and nothing leaks.
 *
 * The field is three motions one after the other, each with its own inverse:
 * - the IVC narrows on breathing in, about its own centreline;
 * - the RV's free wall comes in towards the septum and its base slides to the
 *   apex, on top of what the LV does to it;
 * - the LV shortens and squeezes, in the cardiac frame round it: t along the
 *   long axis (base to apex), r and θ about the LV's own centre line.
 *
 * In both ventricles the base slides towards a still apex and the muscle
 * between them shortens evenly; walls keep their volume, so they thicken by
 * themselves. The atrial roofs stay, so the atria are stretched, and fill,
 * while the ventricles empty, and empty again as the rings come back. What
 * hinges or keeps its own shape in the beat (valve leaflets, papillary
 * muscles) is a state part (`beating-parts.ts`).
 */
import { END_SYSTOLE, add, dot, scale, sub, type HeartState, type Vec3 } from '../core';
import { IVC_CENTRELINE, IVC_RADIUS, IVC_WALL_MM, LV_FRAME, LV_LENGTH_ENDO, baseOval, lvCentre, lvEndo, lvEpi, rvFree } from './heart';
import { smoothstep } from './mesh';
import { centreline } from './primitives';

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
/** A large LV grows away from the breastbone and the RV: this much more behind than in front, as a share of its growth. */
const LV_FRONT = 0.3;
const LV_LEAN = 0.45;
const lvRoom = (th: number): number => 1 - LV_LEAN * Math.cos(th - LV_FRONT);
/**
 * A flat septum: a straight line across the section, `FLAT_AT` of the radius
 * from the middle, facing the RV. How far in it takes the endocardium in
 * direction θ, as a share of the radius; none at the crux and at the apex.
 */
const FLAT_FACING = -0.15;
const FLAT_AT = 0.52;
const flatten = (t: number, th: number): number => {
  const along = smoothstep(4, 26, t) * (1 - smoothstep(60, 78, t));
  const facing = Math.cos(th - FLAT_FACING);
  if (along === 0 || facing <= 0) return 0;
  // the line and the circle, their corner rounded
  return along * (1 - Math.pow(1 + Math.pow(facing / FLAT_AT, 8), -1 / 8));
};
/** 1 on the LV, 0 from `REACH_MM` outside it. */
const near = (outside: number): number => 1 - smoothstep(0, REACH_MM, outside);
/** As `near`, for the lengthwise slide in direction θ: the outflow tract and the pulmonary valve, in front of the aortic root, are held by the great vessels. */
const OUTFLOW = 0.7;
const OUTFLOW_REACH_MM = 30;
const nearAlong = (outside: number, th: number): number =>
  1 - smoothstep(0, REACH_MM + (OUTFLOW_REACH_MM - REACH_MM) * (1 - smoothstep(0.35, 1, Math.abs(th - OUTFLOW))), outside);

/** Cardiac phases at which the valves have closed or start to open: between them all four are shut and no volume changes. */
export const EJECTION_START = 0.05;
export const FILLING_START = 0.43;

/** How contracted the ventricles are at a cardiac phase: 0 at end-diastole, 1 at end-systole. */
export function contractionAt(cardiac: number): number {
  const tension = 0.02; // the little that moves while all valves are shut
  if (cardiac <= EJECTION_START) return tension * smoothstep(0, EJECTION_START, cardiac);
  if (cardiac <= END_SYSTOLE) return tension + ((1 - tension) * (1 - Math.cos((Math.PI * (cardiac - EJECTION_START)) / (END_SYSTOLE - EJECTION_START)))) / 2;
  // relaxation, early filling, a pause, then the atrial kick
  return 1 - tension * smoothstep(END_SYSTOLE, FILLING_START, cardiac) - (0.8 - tension) * smoothstep(FILLING_START, 0.64, cardiac) - 0.2 * smoothstep(0.8, 1, cardiac);
}

/** How far breathing in has got at a breathing phase: 0 at end-expiration, 1 at full inspiration. */
export const inspirationAt = (breathing: number): number => (1 - Math.cos(2 * Math.PI * breathing)) / 2;

export interface TissueMotion {
  /** Whether anything moves at all in this state. */
  readonly moves: boolean;
  /** Where the tissue at `p` in the rest heart is in this state (patient mm). Points that stay come back as given. `known`: kept by the caller for this `p` (`RestPoint`). */
  toMoved(p: Vec3, known?: RestPoint): Vec3;
  /** The rest tissue that is at `q` in this state: the inverse of `toMoved`. */
  toRest(q: Vec3): Vec3;
}

type Motion = Pick<TissueMotion, 'toMoved' | 'toRest'>;

/** A place in the heart: along the LV's axis, distance from it (from `lvCentre(t)`), direction. */
interface Place {
  t: number;
  r: number;
  readonly th: number;
  /** `baseOval(th)`: it costs more than the rest of a step, and the direction stays. */
  readonly oval: number;
}
/**
 * A step in the heart's own coordinates: changes `at` and leaves its direction.
 * The two ventricles work on the same place, so a vertex is converted only once.
 */
type Step = { readonly shift: (at: Place, known?: RestPoint) => void } & Pick<TissueMotion, 'toRest'>;

const STILL: TissueMotion = Object.freeze({ moves: false, toMoved: (p: Vec3) => p, toRest: (q: Vec3) => q });

const { origin, axis, u, v } = LV_FRAME;
// these run for every vertex of every phase, so they are spelled out
const point = (t: number, a: number, b: number): Vec3 => [
  origin[0] + axis[0] * t + u[0] * a + v[0] * b,
  origin[1] + axis[1] * t + u[1] * a + v[1] * b,
  origin[2] + axis[2] * t + u[2] * a + v[2] * b,
];

/** A place with its offsets from the axis, and the axis there. */
interface Spot extends Place {
  readonly a: number;
  readonly b: number;
  readonly c: readonly [number, number];
}

/** What the LV's motion depends on at a place, whatever the state. */
interface ByLeft {
  readonly endo: number;
  readonly epi: number;
  /** Distance outside the epicardium, and the share of its movement there. */
  readonly outside: number;
  readonly near: number;
  readonly squeeze: number;
  readonly shortening: number;
  readonly slide: number;
  readonly flat: number;
  readonly room: number;
}
/** `bends`, `grows`: whether the septum is flat and the LV large in any state asked about; if not, `flat` and `room` are not worked out. */
function byLeft({ t, r, th, oval }: Place, bends = true, grows = true): ByLeft {
  const endo = lvEndo(t, th, oval);
  const epi = Math.max(endo, lvEpi(t, th, oval));
  const outside = Math.max(0, r - epi);
  if (outside >= REACH_MM) return FAR;
  return { endo, epi, outside, near: near(outside), squeeze: squeeze(t), shortening: shorteningAt(t), slide: slide(t) * nearAlong(outside, th), flat: bends ? flatten(t, th) : 0, room: grows ? lvRoom(th) : 1 };
}
const FAR: ByLeft = Object.freeze({ endo: 0, epi: 0, outside: Infinity, near: 0, squeeze: 0, shortening: 0, slide: 0, flat: 0, room: 1 });

/**
 * The LV: `size` = its diameter at rest, 1 = normal, `inward` = share of its
 * radius lost, `travel` = of the mitral ring, mm, `flat` = of the septum, 0..1.
 * Its muscle keeps its volume, so a wide LV has a thinner wall; a septum that
 * is pushed flat keeps its thickness.
 */
function lvMotion(size: number, inward: number, travel: number, flat: number): Step {
  const grown = (room: number): number => (size > 1 ? (size - 1) * room : size - 1);
  /** The section at rest position t, direction θ: endo- and epicardial radius, at rest and moved. */
  const section = (t: number, th: number) => {
    const endo = lvEndo(t, th);
    const epi = Math.max(endo, lvEpi(t, th));
    const share = squeeze(t);
    const k = (1 + grown(lvRoom(th)) * share) * (1 - inward * share);
    const thin = 1 - travel * shorteningAt(t); // lengthwise stretch of the muscle
    const round = k * endo;
    const pushed = flat === 0 ? 0 : flat * flatten(t, th) * round;
    const endoTo = round - pushed;
    const epiTo = Math.sqrt(round * round + (epi * epi - endo * endo) / thin) - pushed;
    return { endo, epi, k: endo > 0 ? endoTo / endo : k, thin, round, pushed, endoTo, epiTo };
  };

  return {
    // it moves away from the axis at `t`, not from the one where it ends up
    shift(at, known) {
      const { t, r } = at;
      const l = known ? (known.left ??= byLeft(at)) : byLeft(at, flat !== 0, size > 1);
      if (l.outside >= REACH_MM) return;
      const { endo, epi } = l;
      const k = (1 + grown(l.room) * l.squeeze) * (1 - inward * l.squeeze);
      const round = k * endo;
      const pushed = flat * l.flat * round;
      const thin = 1 - travel * l.shortening;
      at.r =
        r <= endo ? k * r * (1 - flat * l.flat)
        : r <= epi ? Math.sqrt(round * round + (r * r - endo * endo) / thin) - pushed
        : r + (Math.sqrt(round * round + (epi * epi - endo * endo) / thin) - pushed - epi) * l.near;
      at.t = t + travel * l.slide;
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
        const th = Math.atan2(b, a);
        const s = section(t, th);
        let r: number;
        if (rTo <= s.endoTo) r = rTo / s.k;
        else if (rTo <= s.epiTo) r = Math.sqrt(s.endo * s.endo + s.thin * ((rTo + s.pushed) ** 2 - s.round * s.round));
        else {
          r = rTo;
          for (let i = 0; i < 12; i++) r = rTo - (s.epiTo - s.epi) * near(Math.max(0, r - s.epi));
        }
        const k = rTo > 0 ? r / rTo : 1;
        return { a: ca + a * k, b: cb + b * k, miss: t + travel * slide(t) * nearAlong(Math.max(0, r - s.epi), th) - tTo };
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

/** Normal loss of the RV's depth (free wall to septum) and travel of its free-wall ring beyond what the LV gives it, mm. */
const RV_INWARD = 0.4;
const RV_LENGTHWISE_MM = 16;
const RV_WALL_MM = 4;
/** Its shortening: from the tricuspid ring to its apex; the ring's plane itself moves as one. */
const RV_RING_T = 7;
const RV_APEX_T = 72;
/** The slide grows from the septum, which goes with the LV, to the free wall, and fades over this length outside it, mm. */
const RV_SLIDE_FULL = 24;
const RV_SLIDE_OUT = 36;
/** The slide ends here outside the LV: far out at the ring, and before the skin further down. */
const rvSlideEnd = (t: number): number => 72 - 24 * smoothstep(12, 45, t);
/** The free wall by the tricuspid ring slides most, the outflow tract hardly: radians from the middle up to which it does in full, and where it stops. */
const RV_MIDDLE = -0.7;
const RV_BESIDE: readonly [number, number] = [0.5, 1.4];

/** Share of the ring's travel along the RV: 1 at the ring, 0 at the apex and at the atrial roof. */
const rvSlide = (t: number): number => (t < RV_RING_T ? smoothstep(ROOF_T, 2, t) : 1 - rvShortening(t));
/** ∫ of a bump that is even along the RV with soft ends. */
const rvShortening = (t: number): number => {
  const soft = 10;
  const len = RV_APEX_T - RV_RING_T;
  const x = Math.min(len, t - RV_RING_T);
  const up = x < soft ? soft * ramp(x / soft) : x - soft / 2;
  return (x <= len - soft ? up : up - soft * ramp((x - len + soft) / soft)) / (len - soft);
};
/** How far the direction θ lies above the middle of the free wall, radians. */
const rvUp = (th: number): number => Math.atan2(Math.sin(th - RV_MIDDLE), Math.cos(th - RV_MIDDLE));
const rvBeside = (up: number): number => 1 - smoothstep(RV_BESIDE[0], RV_BESIDE[1], Math.abs(up));
/** The RV narrows below its ring; the ring itself a little, the atrium not. */
const rvSqueeze = (t: number): number => smoothstep(-7, 24, t);

/** Share of an enlargement there is room for, `up` from the middle: the breastbone lies in front of the RV, so a large RV grows downwards and to the right. */
const RV_ROOM = 0;
const rvRoom = (up: number): number => (up < 0 ? 1 : 1 - (1 - RV_ROOM) * smoothstep(0.25, 0.95, up));

/** What the RV's motion depends on at a place, whatever the state. */
interface ByRight {
  readonly epi: number;
  /** Depth of the cavity here. */
  readonly free: number;
  readonly squeeze: number;
  readonly narrow: number;
  readonly slide: number;
  readonly room: number;
}
function byRight(t: number, d: number, th: number, oval?: number): ByRight {
  const squeeze = rvSqueeze(t);
  const up = rvUp(th);
  const end = rvSlideEnd(t);
  const g = d <= 0 || d >= end ? 0 : smoothstep(0, RV_SLIDE_FULL, d) * (1 - smoothstep(end - RV_SLIDE_OUT, end, d));
  return {
    epi: lvEpi(t, th, oval),
    free: rvFree(Math.min(Math.max(t, 4), 74), th),
    squeeze,
    narrow: squeeze * (1 - smoothstep(66, 80, t)),
    slide: g === 0 ? 0 : rvSlide(t) * g * rvBeside(up),
    room: rvRoom(up),
  };
}
/** Inside the LV, behind the atria, past the apex, or too far out for a wall that has moved. */
const untouched = (t: number, d: number): boolean => d <= 0 || d >= 140 || t <= ROOF_T || t >= 110;

/** The RV: `size` = its depth at rest, 1 = normal, `inward` = share of that depth lost, `travel` = of the free-wall ring, mm. */
function rvMotion(size: number, inward: number, travel: number): Step {
  /** In the direction θ: from rest (t, d) to moved, d = distance outside the LV's outer surface. */
  const move = (t: number, d: number, th: number, { free, squeeze, narrow, slide, room }: ByRight = byRight(t, d, th)): readonly [number, number] => {
    const large = size > 1 ? 1 + (size - 1) * room : size;
    const k = 1 + (large * (1 - inward) - 1) * narrow;
    const thick = 1 + 1.4 * inward * squeeze;
    const wall = Math.min(1, free / 8) * RV_WALL_MM; // thins out where the crescent ends
    const shift = free * (k - 1) + wall * (thick - 1);
    const dTo =
      d <= free ? d * k
      : d <= free + wall ? free * k + (d - free) * thick
      : d + shift * (1 - smoothstep(0, Math.max(24, 2.2 * Math.abs(shift)), d - free - wall));
    return [t + travel * slide, dTo];
  };
  /** Chart coordinates: t, distance outside the LV, direction. */
  const chart = (p: Vec3): readonly [number, number, number] => {
    const q = sub(p, origin);
    const t = dot(q, axis);
    const [ca, cb] = lvCentre(t);
    const a = dot(q, u) - ca;
    const b = dot(q, v) - cb;
    const th = Math.atan2(b, a);
    return [t, Math.sqrt(a * a + b * b) - lvEpi(t, th), th];
  };
  const back = (t: number, d: number, th: number): Vec3 => {
    const [ca, cb] = lvCentre(t);
    const r = lvEpi(t, th) + d;
    return point(t, ca + r * Math.cos(th), cb + r * Math.sin(th));
  };
  return {
    shift(at, known) {
      if (known?.right === null) return;
      const { t, r, th, oval } = at;
      const d = r - (known?.right?.epi ?? lvEpi(t, th, oval));
      if (untouched(t, d)) {
        if (known) known.right = null;
        return;
      }
      const [tTo, dTo] = move(t, d, th, known ? (known.right ??= byRight(t, d, th, oval)) : undefined);
      if (tTo === t && dTo === d) return;
      at.t = tTo;
      at.r = lvEpi(tTo, th, oval) + dTo;
    },
    toRest(q) {
      const [tTo, dTo, th] = chart(q);
      if (untouched(tTo, dTo)) return q;
      let t = tTo;
      let d = dTo;
      /** Newton's method for the rest point that moves to (wantT, wantD), from the last one found. */
      const solve = (wantT: number, wantD: number): boolean => {
        const h = 1e-4;
        for (let i = 0; i < 12; i++) {
          const [mt, md] = move(t, d, th);
          const et = mt - wantT;
          const ed = md - wantD;
          if (Math.hypot(et, ed) < 1e-4) return true;
          const [tt, dt] = move(t + h, d, th);
          const [td, dd] = move(t, d + h, th);
          const det = ((tt - mt) * (dd - md) - (td - mt) * (dt - md)) / h;
          t -= ((dd - md) * et - (td - mt) * ed) / det;
          d -= ((tt - mt) * ed - (dt - md) * et) / det;
        }
        return false;
      };
      if (solve(tTo, dTo)) return back(t, d, th);
      // too far for one go: walk there from the place it would move to if it had not moved, in small steps
      t = tTo;
      d = dTo;
      const [t0, d0] = move(t, d, th);
      for (let i = 1; i <= 24; i++) solve(t0 + ((tTo - t0) * i) / 24, d0 + ((dTo - d0) * i) / 24);
      return back(t, d, th);
    },
  };
}

/** The IVC's centreline, with the length along it from the right atrium, mm. */
const IVC_LINE: readonly Vec3[] = centreline(IVC_CENTRELINE, 24).points;
const IVC_ALONG: readonly number[] = IVC_LINE.reduce<number[]>((out, p, i) => [...out, i ? out[i - 1]! + Math.hypot(...sub(p, IVC_LINE[i - 1]!)) : 0], []);
/** It changes width from here on, in full from the second: its first part lies in the atrium. */
const IVC_FROM: readonly [number, number] = [18, 32];
/** The liver round it gives way this far out, mm. */
const IVC_REACH_MM = 16;

/** A point beside the IVC: the nearest point of the centreline, the distance to it, and the share of the change there. */
interface Beside {
  readonly c: Vec3;
  readonly r: number;
  readonly share: number;
}
/**
 * What does not change from state to state about a point of the rest heart.
 * Whoever moves the same vertices again and again keeps one for each.
 */
export interface RestPoint {
  beside?: Beside;
  /** The rest are for points that the IVC leaves where they are: the place, and what each ventricle does with it (null = nothing). */
  place?: Spot;
  left?: ByLeft;
  right?: ByRight | null;
}

/** The IVC: `width` = its inner diameter, 1 = as at rest. */
function ivcMotion(width: number): Motion {
  const lumen = IVC_RADIUS - IVC_WALL_MM;
  const change = lumen * (width - 1);
  const reach = Math.max(IVC_REACH_MM, 2.2 * change);
  const lo = [0, 1, 2].map((k) => Math.min(...IVC_LINE.map((p) => p[k]!)) - IVC_RADIUS - reach);
  const hi = [0, 1, 2].map((k) => Math.max(...IVC_LINE.map((p) => p[k]!)) + IVC_RADIUS + reach);
  const away = (p: Vec3): boolean => p.some((x, k) => x < lo[k]! || x > hi[k]!);
  const nearest = (p: Vec3): Beside => {
    let seg = 0;
    let at = 0;
    let least = Infinity;
    for (let i = 0; i + 1 < IVC_LINE.length; i++) {
      const [ax, ay, az] = IVC_LINE[i]!;
      const [bx, by, bz] = IVC_LINE[i + 1]!;
      const [x, y, z] = [bx - ax, by - ay, bz - az];
      const f = Math.min(1, Math.max(0, ((p[0] - ax) * x + (p[1] - ay) * y + (p[2] - az) * z) / (x * x + y * y + z * z)));
      const d2 = (p[0] - ax - f * x) ** 2 + (p[1] - ay - f * y) ** 2 + (p[2] - az - f * z) ** 2;
      if (d2 < least) {
        least = d2;
        seg = i;
        at = f;
      }
    }
    const c = add(IVC_LINE[seg]!, scale(sub(IVC_LINE[seg + 1]!, IVC_LINE[seg]!), at));
    const r = Math.sqrt(least);
    const along = IVC_ALONG[seg]! + at * (IVC_ALONG[seg + 1]! - IVC_ALONG[seg]!);
    return { c, r, share: smoothstep(...IVC_FROM, along) };
  };
  const to = (r: number, share: number): number =>
    r <= lumen ? r * (1 + (width - 1) * share)
    : r + change * share * (1 - smoothstep(0, reach, r - IVC_RADIUS));
  const from = (rTo: number, share: number): number => {
    const edge = to(lumen, share);
    if (rTo <= edge) return (rTo * lumen) / edge;
    let a = lumen;
    let b = lumen + reach + IVC_RADIUS;
    for (let i = 0; i < 40; i++) {
      const m = (a + b) / 2;
      if (to(m, share) < rTo) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  const along = (p: Vec3, by: (r: number, share: number) => number, known?: RestPoint): Vec3 => {
    if (away(p)) return p;
    const at = known?.beside ?? nearest(p);
    if (known) known.beside = at;
    const { c, r, share } = at;
    if (share === 0 || r === 0 || r >= IVC_RADIUS + reach) return p;
    return add(c, scale(sub(p, c), by(r, share) / r));
  };
  return { toMoved: (p, known) => along(p, to, known), toRest: (q) => along(q, from) };
}

/** The motion from the rest heart to `state`. */
export function tissueMotion(state: HeartState): TissueMotion {
  const { lv, rv, septum, ivc } = state.conditions;
  const beat = contractionAt(state.cardiac);
  const width = ivc.size * (1 - ivc.collapse * inspirationAt(state.breathing));
  const vein = width === 1 ? undefined : ivcMotion(width);
  const rvInward = RV_INWARD * rv.inward * beat;
  const rvTravel = RV_LENGTHWISE_MM * rv.lengthwise * beat;
  let right: Step | undefined;
  if (rv.size !== 1 || rvInward !== 0 || rvTravel !== 0) right = rvMotion(rv.size, rvInward, rvTravel);
  const lvInward = LV_INWARD * lv.inward * beat;
  const lvTravel = LV_LENGTHWISE_MM * lv.lengthwise * beat;
  // flat in diastole, in systole or in both, and in between on the way
  const flat = septum.diastole + (septum.systole - septum.diastole) * beat;
  const left = lv.size !== 1 || lvInward !== 0 || lvTravel !== 0 || flat !== 0 ? lvMotion(lv.size, lvInward, lvTravel, flat) : undefined;
  if (!vein && !right && !left) return STILL;
  /** Both ventricles, for the place `p` takes once the IVC has moved. */
  const placeOf = (p: Vec3): Spot => {
    const [x, y, z] = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
    const t = x * axis[0] + y * axis[1] + z * axis[2];
    const c = lvCentre(t);
    const a = x * u[0] + y * u[1] + z * u[2] - c[0];
    const b = x * v[0] + y * v[1] + z * v[2] - c[1];
    const th = Math.atan2(b, a);
    return { t, r: Math.sqrt(a * a + b * b), th, oval: baseOval(th), a, b, c };
  };
  const beatTo = (p: Vec3, known?: RestPoint): Vec3 => {
    if (known?.left === FAR && known.right === null) return p; // out of reach of both, in every state
    const { t, r, th, oval, a, b, c } = known ? (known.place ??= placeOf(p)) : placeOf(p);
    const at: Place = { t, r, th, oval };
    right?.shift(at, known);
    const same = at.t === t && at.r === r;
    const [ca, cb] = at.t === t ? c : lvCentre(at.t);
    left?.shift(at, same ? known : undefined);
    if (at.t === t && at.r === r) return p;
    const k = r > 0 ? at.r / r : 1;
    return point(at.t, ca + a * k, cb + b * k);
  };
  return {
    moves: true,
    toMoved(p, known) {
      const q = vein ? vein.toMoved(p, known) : p;
      return right || left ? beatTo(q, q === p ? known : undefined) : q;
    },
    toRest(q) {
      const p = left ? left.toRest(q) : q;
      const o = right ? right.toRest(p) : p;
      return vein ? vein.toRest(o) : o;
    },
  };
}
