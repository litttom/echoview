/**
 * The stylised parametric heart and chest (plan step A1), end-diastole,
 * in the `src/core` patient frame (LPS, mm, origin at the xiphisternal
 * skin midline). Sources, dimensions and simplifications: docs/anatomy.md.
 *
 * Painting model the slicer relies on (`drawOrder`): parts at the same
 * nesting depth paint in the order listed here, and deeper parts paint
 * over shallower ones. So every wall (tissue) is listed before the septa,
 * and every cavity or lumen (blood, one level deeper) paints over all of
 * them. Where two chambers meet at a valve, the upstream chamber pokes a few
 * millimetres into the downstream one, so the blood pools join and no wall
 * is left across an open orifice.
 */
import { add, cross, dot, normalize, scale, sub, type Part, type PartMesh, type TissueKind, type Vec3 } from '../core';
import { mergeParts, smoothstep } from './mesh';
import { at, axisFrame, centreline, crescent, ellipsoid, hollowStar, lineFrame, revolve, ringSolid, sheet, shellSector, tube, type AxisFrame, type Centreline } from './primitives';

// ---------------------------------------------------------------------------
// The cardiac frame: t along the LV long axis (base -> apex), s towards the
// septum / right ventricle, w = s × t completes it (superior-anterior side).

/** Centre of the LV base (the plane of the mitral annulus), patient mm. */
export const LV_BASE: Vec3 = [20, 88, 62];
/** Endocardial LV apex is 82 mm from the base, epicardial 91 mm (end-diastole). */
export const LV_LENGTH_ENDO = 82;
const LV_LENGTH_EPI = 91;
const LV_R_ENDO = 23; // internal radius at the base: LVIDd 46 mm
const LV_R_EPI = 31.5; // wall ~ 8.5-9 mm

/** Unit LV long axis, base to apex: left, anterior, inferior. */
export const LV_AXIS: Vec3 = normalize([50, -55, -50]);
/** Unit septal direction (towards the RV): right and anterior, ⊥ LV axis. */
export const SEPTAL: Vec3 = (() => {
  const h: Vec3 = [-1, -0.95, 0];
  return normalize(sub(h, scale(LV_AXIS, dot(h, LV_AXIS))));
})();
/** Unit third axis, SEPTAL × LV_AXIS: superior, a little anterior and left. */
export const CARDIAC_W: Vec3 = cross(SEPTAL, LV_AXIS);

/** Point in cardiac coordinates (t, s, w) mm. */
export function cardiac(t: number, s: number, w: number): Vec3 {
  return add(LV_BASE, add(scale(LV_AXIS, t), add(scale(SEPTAL, s), scale(CARDIAC_W, w))));
}

export const LV_FRAME: AxisFrame = { origin: LV_BASE, axis: LV_AXIS, u: SEPTAL, v: CARDIAC_W };

/** Half-prolate radius profile with a cylindrical base segment. */
function prolate(r0: number, flatTo: number, length: number) {
  return (t: number): number => {
    if (t <= flatTo) return r0;
    const k = (t - flatTo) / (length - flatTo);
    return k >= 1 ? 0 : r0 * Math.sqrt(1 - k * k);
  };
}

type Plane2 = readonly [number, number]; // (s, w) in a plane across the LV axis, mm
const polar = (a: number, b: number) => Math.atan2(b, a);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Smooth minimum of positive lengths (a rounded corner where they cross). */
const softMin = (...r: number[]) => Math.pow(r.reduce((acc, x) => acc + Math.pow(x, -10), 0), -0.1);
/** `n` + 1 evenly spaced values from a to b. */
const steps = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
/** As `steps`, but denser towards a (`from`) or b (`to`), where a dome closes. */
const domeSteps = (a: number, b: number, n: number, dense: 'from' | 'to') =>
  Array.from({ length: n + 1 }, (_, i) => a + (b - a) * (dense === 'from' ? 1 - Math.cos((Math.PI / 2) * (i / n)) : Math.sin((Math.PI / 2) * (i / n))));

// ---------------------------------------------------------------------------
// Landmarks (patient mm). Exported so tests and view presets can aim at them.

/** Mitral orifice centre and aortic annulus centre across the LV axis: the two share the LV base side by side. */
const MV_SW: Plane2 = [-5, -9];
const AV_SW: Plane2 = [12, 9];
/** Centre of the mitral annulus. */
export const MITRAL_CENTRE: Vec3 = cardiac(0, ...MV_SW);
/** Aortic annulus: next to the mitral (aorto-mitral continuity), septal and superior. */
export const AORTIC_VALVE: Vec3 = cardiac(-6, ...AV_SW);
/** Direction from the mitral orifice to the aortic valve, across the LV axis, radians. */
const AORTIC_ANGLE = polar(AV_SW[0] - MV_SW[0], AV_SW[1] - MV_SW[1]);
const MV_AV = Math.hypot(AV_SW[0] - MV_SW[0], AV_SW[1] - MV_SW[1]);

/**
 * The LV narrows from its round mid-section to an oval base that just holds
 * the mitral orifice and the outflow tract, so the walls end at the valve
 * hinges and no flat plate is left beside them.
 */
const LV_T_BASE = -1.5;
const LV_ROUND_FROM = 18; // round, on the axis, from here to the apex
const BASE_HALF: Plane2 = [(15 + MV_AV + 11.5) / 2, 16]; // along the mitral-aortic line, and across it
const BASE_CENTRE: Plane2 = [
  MV_SW[0] + (BASE_HALF[0] - 15) * Math.cos(AORTIC_ANGLE),
  MV_SW[1] + (BASE_HALF[0] - 15) * Math.sin(AORTIC_ANGLE),
];
const lvRound = (t: number) => smoothstep(LV_T_BASE, LV_ROUND_FROM, t);
export const lvCentre = (t: number): Plane2 => [BASE_CENTRE[0] * (1 - lvRound(t)), BASE_CENTRE[1] * (1 - lvRound(t))];
const baseOval = (th: number) => {
  const c = Math.abs(Math.cos(th - AORTIC_ANGLE)) / BASE_HALF[0];
  const s = Math.abs(Math.sin(th - AORTIC_ANGLE)) / BASE_HALF[1];
  return Math.pow(Math.pow(c, 2.5) + Math.pow(s, 2.5), -1 / 2.5);
};
const endoRound = prolate(LV_R_ENDO, 16, LV_LENGTH_ENDO);
const epiRound = prolate(LV_R_EPI, 16, LV_LENGTH_EPI);
/** LV endocardium and epicardium: radius at axial t in direction θ, about `lvCentre(t)`. */
export const lvEndo = (t: number, th: number) => mix(baseOval(th), endoRound(t), lvRound(t));
export const lvEpi = (t: number, th: number) => mix(baseOval(th) + 5.5, epiRound(t), lvRound(t));
/** The LV wall's outer surface: the epicardium, rounded in towards the atrial walls at the base. */
const LV_T_WALL = LV_T_BASE - 2.5;
const lvWallOuter = (t: number, th: number) => lvEpi(t, th) - 4 * Math.pow(Math.max(0, (4 - t) / (4 - LV_T_WALL)), 2);

/** Distance from `from` in direction th to the outline `edge` (polar about `centre`), mm. */
function reach(from: Plane2, th: number, centre: Plane2, edge: (th: number) => number): number {
  let lo = 0;
  let hi = 80;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    const a = from[0] + m * Math.cos(th) - centre[0];
    const b = from[1] + m * Math.sin(th) - centre[1];
    if (Math.hypot(a, b) < edge(polar(a, b))) lo = m;
    else hi = m;
  }
  return lo;
}

/** How far a line at `dist` from the origin along direction `dir` is, looking in direction th. */
const toLine = (th: number, dir: number, dist: number) => {
  const c = Math.cos(th - dir);
  return c > 0.02 ? dist / c : 1e3;
};

/**
 * Mitral orifice, polar about its centre: D-shaped, filling the LV base as
 * far as the aortic root, where its straight side (the anterior leaflet's
 * hinge) lies.
 */
const mitralOrifice = (th: number) =>
  softMin(reach(MV_SW, th, lvCentre(0), (a) => lvEndo(0, a)) - 0.4, toLine(th, AORTIC_ANGLE, MV_AV - 12.5));

/** RV: from the tricuspid annulus, set 5-6 mm further towards the apex than the mitral, to its own apex. */
const RV_T0 = 4;
const RV_FULL = 20; // the crescent has its full depth and wrap from here
const RV_T1 = 74;
/** The crescent is turned towards the inferior (−w) side, round the septum. */
const RV_CENTRE_ANGLE = -0.15;
/** Tricuspid annulus: on the RV base, inferior side of the crescent, against the septum. */
const TV_ANGLE = -0.72;
const TV_T = 5.5;
const TV_HALF: Plane2 = [14, 15]; // across the septum, along it
const TV_SW: Plane2 = (() => {
  const c = lvCentre(TV_T);
  const r = lvEpi(TV_T, TV_ANGLE) + TV_HALF[0];
  return [c[0] + r * Math.cos(TV_ANGLE), c[1] + r * Math.sin(TV_ANGLE)];
})();
export const TRICUSPID_CENTRE: Vec3 = cardiac(TV_T, ...TV_SW);
const tricuspidOrifice = (th: number) =>
  1 / Math.hypot(Math.cos(th - TV_ANGLE) / TV_HALF[0], Math.sin(th - TV_ANGLE) / TV_HALF[1]);

/** Whether a point is clear of the septum's RV side by a leaflet's thickness: open septal leaflets lie against it. */
const offSeptum = (t: number, p: Plane2) => {
  const c = lvCentre(t);
  return Math.hypot(p[0] - c[0], p[1] - c[1]) > lvEpi(t, polar(p[0] - c[0], p[1] - c[1])) + 1.4;
};

const rvAlong = (t: number) => Math.min(1, Math.max(0, (t - RV_FULL) / (RV_T1 - RV_FULL)));
/** 0 at the tricuspid annulus, 1 where the crescent is full: rises like a dome, so the base is rounded. */
const rvBase = (t: number) => {
  const x = Math.min(1, Math.max(0, (t - RV_T0) / (RV_FULL - RV_T0)));
  return Math.sqrt(1 - (1 - x) ** 2);
};
/** Ring positions for the RV: close together at the rounded base. */
const RV_RINGS = [RV_T0, RV_T0 + 0.4, RV_T0 + 1.5, RV_T0 + 3.5, ...steps(RV_T0 + 6, RV_T1, 20)];
/** Depth of the crescent: the tricuspid orifice at the base, full at the inflow, thinning to the RV apex. */
const rvDepth = (t: number) => (t < RV_FULL ? mix(30, 31, rvBase(t)) : 0.4 + 30.6 * Math.pow(1 - Math.pow(rvAlong(t), 1.5), 0.9));
/** Directions the crescent spans at t: round the tricuspid orifice at the base, ±80° round the septum, narrowing to the apex. */
const rvRange = (t: number, extra = 0): Plane2 => {
  const mid = mix(TV_ANGLE, RV_CENTRE_ANGLE, rvBase(t));
  const half = mix(mix(0.68, 1.4, rvBase(t)), 0.35, Math.pow(rvAlong(t), 2)) + extra;
  return [mid - half, mid + half];
};

/** Pulmonary valve: anterior, left and superior of the aortic valve. */
export const PULMONARY_VALVE: Vec3 = add(AORTIC_VALVE, [16, -19, 28]);

/** Aorta: root, ascending, arch, descending, to the diaphragm. */
const AORTA_CTRL: Vec3[] = [
  cardiac(9, 14, 5), // inside the LV outflow tract
  AORTIC_VALVE,
  add(AORTIC_VALVE, [-5, -4, 18]), // sinuses
  add(AORTIC_VALVE, [-12, -6, 42]), // ascending
  [-12, 72, 145],
  [2, 92, 172], // arch, rising posteriorly and to the left
  [20, 122, 172],
  [30, 148, 150],
  [28, 155, 110], // descending, behind the left atrium
  [24, 158, 40],
  [18, 155, -50],
];
const AORTA_RADII = [13.8, 13.2, 17.5, 15.5, 16, 15, 14.5, 13.5, 13, 12.5, 12]; // outer; lumen = outer − 2.2 mm

/**
 * The atria: each a dome that narrows to its valve's orifice and runs a few mm
 * into the ventricle, so the blood is continuous through the valve. They lie
 * against the two sides of one interatrial septum, which starts at the crux,
 * where the septal hinges of the mitral and tricuspid valves meet the
 * interventricular septum.
 */
const ACROSS = polar(TV_SW[0] - MV_SW[0], TV_SW[1] - MV_SW[1]); // from the mitral to the tricuspid orifice
/** Distance of the septal side of each atrium from the mitral centre along ACROSS, mm; the septum fills the gap. */
const LA_SEPTAL_SIDE = 16.2;
const RA_SEPTAL_SIDE = 21.2;

interface Atrium {
  readonly orifice: Plane2;
  readonly orificeT: number;
  readonly outline: (th: number) => number;
  readonly roofT: number;
  readonly bodyT: number;
  readonly body: Plane2;
  /** Semi-axes along ACROSS and perpendicular to it. */
  readonly half: Plane2;
  /** Lines it stays behind: direction, distance from the orifice centre at the body, and at the orifice. */
  readonly limits: readonly (readonly [number, number, number])[];
}
const offset = (p: Plane2, dir: number, d: number): Plane2 => [p[0] + d * Math.cos(dir), p[1] + d * Math.sin(dir)];
const LA: Atrium = {
  orifice: MV_SW, orificeT: 0, outline: mitralOrifice,
  roofT: -34.5, bodyT: -18,
  body: offset(offset(MV_SW, ACROSS, -1), AORTIC_ANGLE, -5), half: [21, 16],
  limits: [[ACROSS, LA_SEPTAL_SIDE, LA_SEPTAL_SIDE], [AORTIC_ANGLE, MV_AV - 15.2, MV_AV - 12.5]],
};
const TV_OFFSET = Math.hypot(TV_SW[0] - MV_SW[0], TV_SW[1] - MV_SW[1]);
const RA: Atrium = {
  orifice: TV_SW, orificeT: TV_T, outline: tricuspidOrifice,
  roofT: -38, bodyT: -17,
  body: offset(offset(TV_SW, ACROSS, 3), ACROSS + Math.PI / 2, 7), half: [24, 24],
  limits: [[ACROSS + Math.PI, TV_OFFSET - RA_SEPTAL_SIDE, TV_OFFSET - RA_SEPTAL_SIDE]],
};

/** An atrium's solid, `pad` mm outside its cavity, reaching `into` mm past the annulus. */
function atrium(a: Atrium, pad: number, into: number): PartMesh {
  const roof = a.roofT - pad;
  const neck = (t: number) => smoothstep(a.orificeT - 10, a.orificeT - 1, t); // 0 = body, 1 = orifice
  const centre = (t: number): Plane2 => [mix(a.body[0], a.orifice[0], neck(t)), mix(a.body[1], a.orifice[1], neck(t))];
  const radius = (t: number, th: number) => {
    const dome = t >= a.bodyT ? 1 : Math.sqrt(Math.max(0, 1 - ((t - a.bodyT) / (roof - a.bodyT)) ** 2));
    const body = Math.pow(Math.pow(Math.abs(Math.cos(th - ACROSS)) / (a.half[0] + pad), 2.5) + Math.pow(Math.abs(Math.sin(th - ACROSS)) / (a.half[1] + pad), 2.5), -1 / 2.5);
    const c = centre(t);
    const free = mix(body, a.outline(th) + pad, neck(t));
    const limits = a.limits.map(([dir, back, front]) => toLine(th, dir, mix(back, front, neck(t) ** 3) + pad - ((c[0] - a.orifice[0]) * Math.cos(dir) + (c[1] - a.orifice[1]) * Math.sin(dir))));
    return dome * softMin(free, ...limits);
  };
  return ringSolid(LV_FRAME, [...domeSteps(roof, a.bodyT, 9, 'from'), ...steps(a.bodyT, a.orificeT, 10).slice(1), a.orificeT + into], centre, radius, 32);
}

/** The point the pericardium is star-shaped about. */
export const PERICARDIUM_CENTRE: Vec3 = cardiac(18, 10, 0);

/** Chamber centres and vessel centrelines, landmarks for the view presets (A2). */
export const LA_CENTRE: Vec3 = cardiac(LA.bodyT, ...LA.body);
export const RA_CENTRE: Vec3 = cardiac(RA.bodyT, ...RA.body);
/** Aorta centreline control points: LVOT, valve, sinuses, ascending, arch, descending to the diaphragm. */
export const AORTA_CENTRELINE: readonly Vec3[] = AORTA_CTRL;
/** IVC centreline control points, from the right atrium down through the liver. */
export const IVC_CENTRELINE: readonly Vec3[] = [add(RA_CENTRE, [5, 6, -12]), add(RA_CENTRE, [1, 14, -34]), [-35, 114, -34], [-38, 128, -110]];

// ---------------------------------------------------------------------------

interface Spec {
  id: string;
  label: string;
  colour: string;
  kind: TissueKind;
  inside?: string;
  mesh: () => PartMesh;
}

/** A vessel: wall (tissue) and lumen (blood) on one centreline. */
function vessel(
  id: string,
  label: string,
  ctrl: readonly Vec3[],
  radii: readonly number[],
  wallMm: number,
  colours: readonly [string, string],
  segments: number,
  samples: number,
): { wall: Spec; lumen: Spec; line: Centreline; radius: (p: number) => number } {
  const line = centreline(ctrl, samples);
  const n = radii.length - 1;
  const radius = (p: number) => {
    const f = Math.min(n, Math.max(0, p * n));
    const i = Math.min(n - 1, Math.floor(f));
    const k = smoothstep(0, 1, f - i);
    return radii[i]! + (radii[i + 1]! - radii[i]!) * k;
  };
  // the lumen ends 1 mm (along the curve) inside the wall's caps
  const len = line.points.reduce((acc, p, i) => (i ? acc + Math.hypot(...sub(p, line.points[i - 1]!)) : 0), 0);
  const trim = 1 / len;
  return {
    line,
    radius,
    wall: { id: `${id}-wall`, label: `${label} wall`, colour: colours[0], kind: 'tissue', inside: 'chest', mesh: () => tube(line, radius, segments) },
    lumen: {
      id: `${id}-lumen`,
      label,
      colour: colours[1],
      kind: 'blood',
      inside: `${id}-wall`,
      mesh: () => tube(line, (p) => radius(p) - wallMm, segments, trim, 1 - trim),
    },
  };
}

/**
 * An open AV-valve leaflet: hinged on the arc `fromDeg`..`toDeg` of the
 * orifice `outline` at axial `hingeT`, reaching `length` mm into the
 * ventricle and leaning in to `tip` of the orifice's width at its free edge.
 * It is drawn in wherever it would leave the region `within`.
 */
function openLeaflet(orifice: Plane2, outline: (th: number) => number, hingeT: number, fromDeg: number, toDeg: number, length: number, tip: number, within: (t: number, p: Plane2) => boolean = () => true): PartMesh {
  return sheet(
    (a, b) => {
      const th = ((fromDeg + (toDeg - fromDeg) * a) * Math.PI) / 180;
      const t = hingeT + length * b;
      let r = (outline(th) - 1.3) * (1 - (1 - tip) * Math.pow(b, 0.85));
      while (r > 0 && !within(t, offset(orifice, th, r))) r -= 0.1;
      return cardiac(t, orifice[0] + r * Math.cos(th), orifice[1] + r * Math.sin(th));
    },
    10,
    6,
    2,
  );
}

/** Closed semilunar valve (aortic, pulmonary): a shallow dome across the root, bulging towards the ventricle. */
function closedSemilunar(line: Centreline, p: number, radius: number): PartMesh {
  const { c, t, n, b } = lineFrame(line, p);
  return sheet(
    (a, r) => {
      const th = 2 * Math.PI * a;
      const rr = Math.max(0.4, radius * r);
      const sag = 3 * (1 - r * r); // the closed cusps sag towards the ventricle
      return add(add(c, scale(t, -sag)), add(scale(n, rr * Math.cos(th)), scale(b, rr * Math.sin(th))));
    },
    24,
    5,
    1.9,
  );
}

const C = {
  chest: '#c9b8a6',
  sternum: '#ece4d2',
  lung: '#d9a7a9',
  liver: '#8a4b3b',
  pericardium: '#f2dc9b',
  myoL: '#b5413f',
  myoR: '#c0605a',
  atrium: '#c77a6e',
  septum: '#8f2f33',
  bloodL: '#e0332f',
  bloodR: '#3d6fd1',
  aorta: '#d07a5c',
  pa: '#8a86c9',
  vein: '#7f9ad6',
  valve: '#f6eed8',
  papillary: '#7a2427',
};

function specs(): Spec[] {
  const aorta = vessel('aorta', 'Aorta', AORTA_CTRL, AORTA_RADII, 2.2, [C.aorta, C.bloodL], 20, 90);

  // RV outflow tract: from the anterior-superior RV body up to the pulmonary valve
  const rvotStart = at(LV_FRAME, 11, (LV_R_EPI + 12.5) * Math.cos(0.52), (LV_R_EPI + 12.5) * Math.sin(0.52));
  const rvot = vessel('rvot', 'Right ventricular outflow tract', [at(LV_FRAME, 13, 44 * Math.cos(0.05), 44 * Math.sin(0.05)), rvotStart, add(add(rvotStart, scale(sub(PULMONARY_VALVE, rvotStart), 0.55)), [0, -3, 0]), add(PULMONARY_VALVE, [0, 1, -2])], [13, 13, 13, 12.5], 3.5, [C.myoR, C.bloodR], 18, 20);
  const paDir = normalize([12, 26, 24]);
  const PA_BIF = add(PULMONARY_VALVE, scale(paDir, 40));
  const pa = vessel('pa', 'Pulmonary artery', [add(PULMONARY_VALVE, scale(paDir, -5.5)), PULMONARY_VALVE, add(PULMONARY_VALVE, scale(paDir, 20)), PA_BIF], [12.5, 12.5, 13, 13], 1.8, [C.pa, C.bloodR], 18, 30);
  const rpa = vessel('rpa', 'Right pulmonary artery', [add(PA_BIF, [3, -2, -2]), add(PA_BIF, [-15, 14, -6]), add(PA_BIF, [-42, 24, -10]), add(PA_BIF, [-62, 26, -14])], [9.5, 9.5, 9, 8.5], 1.5, [C.pa, C.bloodR], 14, 26);
  const lpa = vessel('lpa', 'Left pulmonary artery', [add(PA_BIF, [-3, -2, -1]), add(PA_BIF, [14, 12, 2]), add(PA_BIF, [32, 26, -2]), add(PA_BIF, [44, 34, -8])], [9.5, 9.5, 9, 8.5], 1.5, [C.pa, C.bloodR], 14, 22);

  const raCentre = RA_CENTRE;
  const svc = vessel('svc', 'Superior vena cava', [add(raCentre, [-4, 4, 14]), add(raCentre, [-6, 2, 40]), [-42, 80, 150], [-40, 84, 185]], [10, 10, 10, 10], 1.5, [C.vein, C.bloodR], 16, 24);
  const ivc = vessel('ivc', 'Inferior vena cava', [...IVC_CENTRELINE], [11, 11, 11, 11], 1.5, [C.vein, C.bloodR], 16, 24);

  const vessels = [aorta, rvot, pa, rpa, lpa, svc, ivc];
  const aoValveP = 1 / (AORTA_CTRL.length - 1);
  const paValveP = 1 / 3;

  const chestFrame = axisFrame([0, 115, 5], [0, 0, 1], [1, 0, 0]);

  const deg = 180 / Math.PI;
  const aortic = AORTIC_ANGLE * deg;
  const across = ACROSS * deg;

  const parts: Spec[] = [
    {
      id: 'chest',
      label: 'Chest wall',
      colour: C.chest,
      kind: 'tissue',
      mesh: () =>
        revolve(
          chestFrame,
          -230,
          235,
          (z) => {
            const k = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z - 2.5) / 232.5, 6)), 1 / 6);
            return [165 * k, 115 * k];
          },
          36,
          56,
        ),
    },
    { id: 'sternum', label: 'Sternum', colour: C.sternum, kind: 'tissue', inside: 'chest', mesh: () => revolve(axisFrame([0, 12, 70], [0, 0, 1], [1, 0, 0]), -75, 105, (z) => { const k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(z - 15) / 90, 8))); return [15 * k, 5.5 * k]; }, 14, 16) },
    { id: 'lung-right', label: 'Right lung', colour: C.lung, kind: 'tissue', inside: 'chest', mesh: () => ellipsoid(axisFrame([-95, 115, 85], [0, 0, 1], [1, 0, 0]), [115, 55, 80], 20, 28) },
    { id: 'lung-left', label: 'Left lung', colour: C.lung, kind: 'tissue', inside: 'chest', mesh: () => ellipsoid(axisFrame([102, 118, 95], [0, 0, 1], [1, 0, 0]), [105, 50, 78], 20, 28) },
    // liver: its left lobe reaches forward under the xiphisternum, so the subcostal views look through it (A2)
    { id: 'liver', label: 'Liver', colour: C.liver, kind: 'tissue', inside: 'chest', mesh: () => ellipsoid(axisFrame([-20, 70, -62], [1, 0, 0.12], [0, 0, 1]), [100, 58, 66], 18, 28) },
    {
      id: 'pericardium',
      label: 'Pericardium',
      colour: C.pericardium,
      kind: 'tissue',
      inside: 'chest',
      mesh: () => pericardium(PERICARDIUM_CENTRE, [parts.find((p) => p.id === 'lv-wall')!, parts.find((p) => p.id === 'rv-wall')!, parts.find((p) => p.id === 'la-wall')!, parts.find((p) => p.id === 'ra-wall')!]),
    },
    // --- walls (tissue) ---
    // each atrium runs on under its ventricle's base, so the ventricles paint over the atria, and the LV over the RV
    { id: 'la-wall', label: 'Left atrial wall', colour: C.atrium, kind: 'tissue', inside: 'chest', mesh: () => atrium(LA, 2.5, 3) },
    { id: 'ra-wall', label: 'Right atrial wall', colour: C.atrium, kind: 'tissue', inside: 'chest', mesh: () => atrium(RA, 2.5, 5) },
    {
      id: 'rv-wall',
      label: 'Right ventricular wall',
      colour: C.myoR,
      kind: 'tissue',
      inside: 'chest',
      mesh: () => crescent(LV_FRAME, [RV_T0 - 3.5, ...RV_RINGS, RV_T1 + 3], lvCentre, (t, th) => lvEpi(t, th) - 3, (t) => rvDepth(Math.min(t, RV_T1)) + 7, (t) => rvRange(Math.min(t, RV_T1), t < RV_T0 ? 0 : 0.14), 24),
    },
    { id: 'lv-wall', label: 'Left ventricular wall', colour: C.myoL, kind: 'tissue', inside: 'chest', mesh: () => ringSolid(LV_FRAME, [...steps(LV_T_WALL, LV_ROUND_FROM, 9), ...domeSteps(LV_ROUND_FROM, LV_LENGTH_EPI, 16, 'to').slice(1)], lvCentre, lvWallOuter, 40) },
    ...vessels.map((v) => v.wall),
    // --- septa (tissue, painted over the walls, under the blood) ---
    {
      id: 'iv-septum',
      label: 'Interventricular septum',
      colour: C.septum,
      kind: 'tissue',
      inside: 'chest',
      // the septal part of the LV wall, from the crux (level with the mitral hinge) to near the apex
      mesh: () =>
        shellSector(LV_FRAME, [LV_T_WALL, ...steps(LV_T_BASE, LV_LENGTH_ENDO - 8, 20)], lvCentre, (t, th) => lvEndo(t, th) - 1, (t, th) => lvEpi(t, th) + 0.2, (t) => rvRange(Math.max(t, RV_FULL), -0.08), 20),
    },
    {
      id: 'ia-septum',
      label: 'Interatrial septum',
      colour: C.septum,
      kind: 'tissue',
      inside: 'chest',
      // fills the gap between the atria, from the crux to the roof
      mesh: () => {
        const mid = offset(MV_SW, ACROSS, (LA_SEPTAL_SIDE + RA_SEPTAL_SIDE) / 2);
        const t0 = Math.max(LA.roofT, RA.roofT) + 1;
        return sheet(
          (a, b) => {
            const k = 2 * a - 1; // −1..1 from roof to crux
            const half = 15 * Math.sqrt(1 - 0.75 * Math.max(0, -k) ** 2);
            const [s, w] = offset(mid, ACROSS + Math.PI / 2, half * (2 * b - 1));
            return cardiac(mix(t0, 1, a), s, w);
          },
          12,
          6,
          RA_SEPTAL_SIDE - LA_SEPTAL_SIDE + 0.8,
        );
      },
    },
    // --- blood (one level deeper: painted over all tissue above) ---
    { id: 'lv-cavity', label: 'Left ventricle', colour: C.bloodL, kind: 'blood', inside: 'lv-wall', mesh: () => ringSolid(LV_FRAME, [...steps(LV_T_BASE, LV_ROUND_FROM, 9), ...domeSteps(LV_ROUND_FROM, LV_LENGTH_ENDO, 16, 'to').slice(1)], lvCentre, lvEndo, 40) },
    { id: 'rv-cavity', label: 'Right ventricle', colour: C.bloodR, kind: 'blood', inside: 'rv-wall', mesh: () => crescent(LV_FRAME, RV_RINGS, lvCentre, lvEpi, rvDepth, rvRange, 24) },
    { id: 'la-cavity', label: 'Left atrium', colour: C.bloodL, kind: 'blood', inside: 'la-wall', mesh: () => atrium(LA, 0, 1.5) },
    { id: 'ra-cavity', label: 'Right atrium', colour: C.bloodR, kind: 'blood', inside: 'ra-wall', mesh: () => atrium(RA, 0, 3) },
    ...vessels.map((v) => v.lumen),
    // --- valves and papillary muscles (inside the blood they sit in) ---
    {
      id: 'mitral-anterior-leaflet',
      label: 'Anterior mitral leaflet',
      colour: C.valve,
      kind: 'tissue',
      inside: 'lv-cavity',
      mesh: () => openLeaflet(MV_SW, mitralOrifice, 0.6, aortic - 95, aortic + 50, 22, 0.5),
    },
    {
      id: 'mitral-posterior-leaflet',
      label: 'Posterior mitral leaflet',
      colour: C.valve,
      kind: 'tissue',
      inside: 'lv-cavity',
      mesh: () => openLeaflet(MV_SW, mitralOrifice, 0.6, aortic + 58, aortic + 257, 14, 0.62),
    },
    {
      id: 'tricuspid-valve',
      label: 'Tricuspid valve',
      colour: C.valve,
      kind: 'tissue',
      inside: 'rv-cavity',
      // three leaflets in one part: septal (against the septum), anterior (free wall and front), posterior (inferior)
      mesh: () =>
        mergeParts(
          openLeaflet(TV_SW, tricuspidOrifice, TV_T, across + 130, across + 230, 14, 0.6, offSeptum),
          openLeaflet(TV_SW, tricuspidOrifice, TV_T, across - 25, across + 120, 18, 0.55, offSeptum),
          openLeaflet(TV_SW, tricuspidOrifice, TV_T, across + 240, across + 325, 14, 0.6, offSeptum),
        ),
    },
    { id: 'aortic-valve', label: 'Aortic valve', colour: C.valve, kind: 'tissue', inside: 'aorta-lumen', mesh: () => closedSemilunar(aorta.line, aoValveP, aorta.radius(aoValveP) - 2.2 - 1.3) },
    { id: 'pulmonary-valve', label: 'Pulmonary valve', colour: C.valve, kind: 'tissue', inside: 'pa-lumen', mesh: () => closedSemilunar(pa.line, paValveP, pa.radius(paValveP) - 1.8 - 1.3) },
    ...papillary(),
  ];
  return parts;
}

/** Two LV papillary muscles at mid-ventricle: anterolateral and posteromedial. */
function papillary(): Spec[] {
  const t = 47;
  const mk = (id: string, label: string, angle: number): Spec => {
    const r = endoRound(t) - 6.5;
    const c = at(LV_FRAME, t, r * Math.cos(angle), r * Math.sin(angle));
    return { id, label, colour: C.papillary, kind: 'tissue', inside: 'lv-cavity', mesh: () => ellipsoid(axisFrame(c, LV_AXIS, SEPTAL), [13, 5.5, 5.5], 10, 14) };
  };
  return [
    // lateral is −s; anterior-superior side is +w
    mk('papillary-anterolateral', 'Anterolateral papillary muscle', Math.PI - 0.75),
    mk('papillary-posteromedial', 'Posteromedial papillary muscle', Math.PI + 1.25),
  ];
}

/** A thin sac hugging the four chambers: star-shaped envelope + 3 mm, 2 mm thick. */
function pericardium(centre: Vec3, chambers: readonly Spec[]): PartMesh {
  const verts: Vec3[] = [];
  for (const c of chambers) {
    const p = c.mesh().positions;
    for (let i = 0; i < p.length; i += 3) verts.push(sub([p[i]!, p[i + 1]!, p[i + 2]!], centre));
  }
  const f = axisFrame(centre, LV_AXIS, SEPTAL);
  const cosCone = Math.cos((22 * Math.PI) / 180);
  const support = (d: Vec3): number => {
    let best = 20;
    for (const v of verts) {
      const len = Math.hypot(v[0], v[1], v[2]);
      const c = dot(v, d) / len;
      if (c > cosCone && len * c > best) best = len * c;
    }
    return best;
  };
  // sample on the star grid once, then smooth by averaging neighbouring directions
  const cache = new Map<string, number>();
  const key = (d: Vec3) => d.map((x) => x.toFixed(4)).join(',');
  const smooth = (d: Vec3): number => {
    const k = key(d);
    const hit = cache.get(k);
    if (hit !== undefined) return hit;
    const u = normalize(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const w = cross(d, u);
    let sum = 0;
    let n = 0;
    for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      sum += support(normalize(add(d, add(scale(u, 0.12 * a), scale(w, 0.12 * b)))));
      n++;
    }
    const r = sum / n + 3;
    cache.set(k, r);
    return r;
  };
  return hollowStar(f, smooth, 2, 22, 36);
}

/**
 * Build the model: every part a closed mesh with id, label, colour and
 * kind, in painting order (see the module comment). This is the rest heart:
 * normal, end-diastole. Deterministic, but built afresh on every call (tens
 * of ms): build it once and pass it on. `model.ts` moves it.
 */
export function buildHeartModel(): Part[] {
  const out: Part[] = [];
  for (const s of specs()) {
    const part: Part = s.inside === undefined
      ? { id: s.id, label: s.label, colour: s.colour, kind: s.kind, mesh: s.mesh() }
      : { id: s.id, label: s.label, colour: s.colour, kind: s.kind, inside: s.inside, mesh: s.mesh() };
    out.push(part);
  }
  return out;
}

/** Total triangle count of a set of parts. */
export function triangleCount(parts: readonly Part[]): number {
  return parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0);
}
