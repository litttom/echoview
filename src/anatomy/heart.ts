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
import { smoothstep } from './mesh';
import { at, axisFrame, centreline, crescent, ellipsoid, hollowStar, lineFrame, revolve, sheet, tube, type AxisFrame, type Centreline } from './primitives';

// ---------------------------------------------------------------------------
// The cardiac frame: t along the LV long axis (base -> apex), s towards the
// septum / right ventricle, w = s × t completes it (superior-anterior side).

/** Centre of the LV base (the plane of the mitral annulus), patient mm. */
export const LV_BASE: Vec3 = [20, 88, 62];
/** Endocardial LV apex is 82 mm from the base, epicardial 91 mm (end-diastole). */
const LV_LENGTH_ENDO = 82;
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

const LV_FRAME: AxisFrame = { origin: LV_BASE, axis: LV_AXIS, u: SEPTAL, v: CARDIAC_W };

/** Half-prolate radius profile with a cylindrical base segment. */
function prolate(r0: number, flatTo: number, length: number) {
  return (t: number): number => {
    if (t <= flatTo) return r0;
    const k = (t - flatTo) / (length - flatTo);
    return k >= 1 ? 0 : r0 * Math.sqrt(1 - k * k);
  };
}
const lvEndo = prolate(LV_R_ENDO, 16, LV_LENGTH_ENDO);
const lvEpi = prolate(LV_R_EPI, 16, LV_LENGTH_EPI);

// ---------------------------------------------------------------------------
// Landmarks (patient mm). Exported so tests and view presets can aim at them.

const MV_CENTRE_CARDIAC = [0, -7, -5] as const;
/** Centre of the mitral annulus. */
export const MITRAL_CENTRE: Vec3 = cardiac(...MV_CENTRE_CARDIAC);
const MV_RADIUS = 14.5;
/**
 * Start angle (degrees about the LV axis from SEPTAL) of the anterior mitral
 * leaflet's 125° sector: centred on the aortic valve, which it is continuous
 * with (aorto-mitral continuity). The posterior leaflet takes the opposite
 * 195°, with 10° commissures between them. Set by A2 from the PLAX and A3C slices.
 */
const AML_FROM = -99;

/** RV crescent: from t = 6 (tricuspid offset below the mitral plane) to t = 68. */
const RV_T0 = 6;
const RV_T1 = 68;
const rvDepth = (t: number) => 31 * Math.pow(Math.max(0, 1 - (t - RV_T0) / (RV_T1 - RV_T0 + 4)), 0.75) + 1.5;
const rvHalfAngle = (t: number) => (80 - 25 * ((t - RV_T0) / (RV_T1 - RV_T0))) * (Math.PI / 180);
/** The crescent is turned towards the inferior (−w) side, round the septum. */
const RV_CENTRE_ANGLE = -0.15;

/** Tricuspid annulus: on the RV base, inferior side of the crescent. */
const TV_ANGLE = RV_CENTRE_ANGLE - 0.35;
const TV_RADIAL = LV_R_EPI + 13;
export const TRICUSPID_CENTRE: Vec3 = at(LV_FRAME, RV_T0 + 1, TV_RADIAL * Math.cos(TV_ANGLE), TV_RADIAL * Math.sin(TV_ANGLE));
const TV_RADIUS = 12.5;

/** Aortic annulus: next to the mitral (aorto-mitral continuity), septal and superior. */
export const AORTIC_VALVE: Vec3 = cardiac(-4, 12, 9);
/** Pulmonary valve: anterior, left and superior of the aortic valve. */
export const PULMONARY_VALVE: Vec3 = add(AORTIC_VALVE, [16, -19, 28]);

/** Aorta: root, ascending, arch, descending, to the diaphragm. */
const AORTA_CTRL: Vec3[] = [
  cardiac(5, 9, 5), // inside the LV outflow tract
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
const AORTA_RADII = [13.2, 13.2, 17.5, 15.5, 16, 15, 14.5, 13.5, 13, 12.5, 12]; // outer; lumen = outer − 2.2 mm

/** Left atrium: posterior and superior of the mitral annulus. */
const LA_FRAME = axisFrame(cardiac(-17, -11, -10), LV_AXIS, SEPTAL);
const LA_R: readonly [number, number, number] = [21, 19, 20];
/** Right atrium: over the tricuspid annulus, right of the left atrium. */
const RA_FRAME = axisFrame(add(TRICUSPID_CENTRE, add(scale(LV_AXIS, -21), scale(SEPTAL, 3))), LV_AXIS, SEPTAL);
const RA_R: readonly [number, number, number] = [23, 21, 21];

/** Chamber centres and vessel centrelines, landmarks for the view presets (A2). */
export const LA_CENTRE: Vec3 = LA_FRAME.origin;
export const RA_CENTRE: Vec3 = RA_FRAME.origin;
/** Aorta centreline control points: LVOT, valve, sinuses, ascending, arch, descending to the diaphragm. */
export const AORTA_CENTRELINE: readonly Vec3[] = AORTA_CTRL;
/** IVC centreline control points, from the right atrium down through the liver. */
export const IVC_CENTRELINE: readonly Vec3[] = [add(RA_CENTRE, [2, 6, -14]), add(RA_CENTRE, [4, 14, -38]), [-12, 112, -30], [-10, 128, -110]];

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

/** Funnel-shaped open AV leaflet (mitral, tricuspid): from the annulus arc towards the apex. */
function openLeaflet(centre: Vec3, axis: Vec3, u: Vec3, ringR: number, fromDeg: number, toDeg: number, length: number, tipR: number, startT: number): PartMesh {
  const v = cross(axis, u);
  return sheet(
    (a, b) => {
      const th = ((fromDeg + (toDeg - fromDeg) * a) * Math.PI) / 180;
      const r = ringR + (tipR - ringR) * b;
      const c = add(centre, scale(axis, startT + length * b * Math.cos(Math.asin(Math.min(0.95, (ringR - tipR) / length)))));
      return add(c, add(scale(u, r * Math.cos(th)), scale(v, r * Math.sin(th))));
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
    1.6,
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
  const rvotStart = at(LV_FRAME, 16, (LV_R_EPI + 11) * Math.cos(0.55), (LV_R_EPI + 11) * Math.sin(0.55));
  const rvot = vessel('rvot', 'Right ventricular outflow tract', [rvotStart, add(rvotStart, scale(sub(PULMONARY_VALVE, rvotStart), 0.5)), add(PULMONARY_VALVE, [0, 1, -2])], [13, 13, 12.5], 3.5, [C.myoR, C.bloodR], 18, 20);
  const paDir = normalize([12, 26, 24]);
  const PA_BIF = add(PULMONARY_VALVE, scale(paDir, 40));
  const pa = vessel('pa', 'Pulmonary artery', [add(PULMONARY_VALVE, scale(paDir, -5.5)), PULMONARY_VALVE, add(PULMONARY_VALVE, scale(paDir, 20)), PA_BIF], [12.5, 12.5, 13, 13], 1.8, [C.pa, C.bloodR], 18, 30);
  const rpa = vessel('rpa', 'Right pulmonary artery', [add(PA_BIF, [3, -2, -2]), add(PA_BIF, [-15, 14, -6]), add(PA_BIF, [-42, 24, -10]), add(PA_BIF, [-62, 26, -14])], [9.5, 9.5, 9, 8.5], 1.5, [C.pa, C.bloodR], 14, 26);
  const lpa = vessel('lpa', 'Left pulmonary artery', [add(PA_BIF, [-3, -2, -1]), add(PA_BIF, [14, 12, 2]), add(PA_BIF, [32, 26, -2]), add(PA_BIF, [44, 34, -8])], [9.5, 9.5, 9, 8.5], 1.5, [C.pa, C.bloodR], 14, 22);

  const raCentre = RA_FRAME.origin;
  const svc = vessel('svc', 'Superior vena cava', [add(raCentre, [-4, 4, 14]), add(raCentre, [-6, 2, 40]), [-42, 80, 150], [-40, 84, 185]], [10, 10, 10, 10], 1.5, [C.vein, C.bloodR], 16, 24);
  const ivc = vessel('ivc', 'Inferior vena cava', [...IVC_CENTRELINE], [11, 11, 11, 11], 1.5, [C.vein, C.bloodR], 16, 24);

  const vessels = [aorta, rvot, pa, rpa, lpa, svc, ivc];
  const aoValveP = 1 / (AORTA_CTRL.length - 1);
  const paValveP = 1 / 3;

  const chestFrame = axisFrame([0, 115, 5], [0, 0, 1], [1, 0, 0]);
  const pericardiumCentre = cardiac(18, 10, 0);

  const lvU = SEPTAL;
  const mvAxis = LV_AXIS;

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
      mesh: () => pericardium(pericardiumCentre, [parts.find((p) => p.id === 'lv-wall')!, parts.find((p) => p.id === 'rv-wall')!, parts.find((p) => p.id === 'la-wall')!, parts.find((p) => p.id === 'ra-wall')!]),
    },
    // --- walls (tissue) ---
    { id: 'lv-wall', label: 'Left ventricular wall', colour: C.myoL, kind: 'tissue', inside: 'chest', mesh: () => revolve(LV_FRAME, 0, LV_LENGTH_EPI, (t) => [lvEpi(t), lvEpi(t)], 26, 40) },
    { id: 'rv-wall', label: 'Right ventricular wall', colour: C.myoR, kind: 'tissue', inside: 'chest', mesh: () => crescent(LV_FRAME, RV_T0 - 3, RV_T1 + 4, (t) => lvEpi(t), (t) => rvDepth(Math.min(t, RV_T1)), (t) => rvHalfAngle(Math.min(Math.max(t, RV_T0), RV_T1)) + 0.12, 4, 20, 22, RV_CENTRE_ANGLE) },
    { id: 'la-wall', label: 'Left atrial wall', colour: C.atrium, kind: 'tissue', inside: 'chest', mesh: () => ellipsoid(LA_FRAME, [LA_R[0] + 2.5, LA_R[1] + 2.5, LA_R[2] + 2.5], 18, 28) },
    { id: 'ra-wall', label: 'Right atrial wall', colour: C.atrium, kind: 'tissue', inside: 'chest', mesh: () => ellipsoid(RA_FRAME, [RA_R[0] + 2.5, RA_R[1] + 2.5, RA_R[2] + 2.5], 18, 28) },
    ...vessels.map((v) => v.wall),
    // --- septa (tissue, painted over the walls, under the blood) ---
    {
      id: 'iv-septum',
      label: 'Interventricular septum',
      colour: C.septum,
      kind: 'tissue',
      inside: 'chest',
      mesh: () =>
        sheet(
          (a, b) => {
            const t = 4 + (LV_LENGTH_ENDO - 14) * a;
            const th = RV_CENTRE_ANGLE + (b - 0.5) * 2 * (rvHalfAngle(Math.min(t, RV_T1)) * 0.9);
            const r = (lvEndo(t) + lvEpi(t)) / 2;
            return at(LV_FRAME, t, r * Math.cos(th), r * Math.sin(th));
          },
          18,
          14,
          8,
        ),
    },
    {
      id: 'ia-septum',
      label: 'Interatrial septum',
      colour: C.septum,
      kind: 'tissue',
      inside: 'chest',
      mesh: () => {
        const la = LA_FRAME.origin;
        const ra = RA_FRAME.origin;
        const n = normalize(sub(ra, la));
        const mid = add(la, scale(n, LA_R[1] + 0.5 * (Math.hypot(...sub(ra, la)) - LA_R[1] - RA_R[1])));
        const u = normalize(cross(n, LV_AXIS));
        const v = cross(n, u);
        return sheet((a, b) => {
          const th = 2 * Math.PI * a;
          const r = Math.max(0.5, 15 * b);
          return add(mid, add(scale(u, r * Math.cos(th)), scale(v, r * Math.sin(th))));
        }, 20, 4, 5);
      },
    },
    // --- blood (one level deeper: painted over all tissue above) ---
    { id: 'lv-cavity', label: 'Left ventricle', colour: C.bloodL, kind: 'blood', inside: 'lv-wall', mesh: () => revolve(LV_FRAME, 1.5, LV_LENGTH_ENDO, (t) => [lvEndo(t), lvEndo(t)], 26, 40) },
    { id: 'rv-cavity', label: 'Right ventricle', colour: C.bloodR, kind: 'blood', inside: 'rv-wall', mesh: () => crescent(LV_FRAME, RV_T0, RV_T1, (t) => lvEpi(t), rvDepth, rvHalfAngle, 0, 20, 22, RV_CENTRE_ANGLE) },
    { id: 'la-cavity', label: 'Left atrium', colour: C.bloodL, kind: 'blood', inside: 'la-wall', mesh: () => ellipsoid(LA_FRAME, LA_R, 18, 28) },
    { id: 'ra-cavity', label: 'Right atrium', colour: C.bloodR, kind: 'blood', inside: 'ra-wall', mesh: () => ellipsoid(RA_FRAME, RA_R, 18, 28) },
    ...vessels.map((v) => v.lumen),
    // --- valves and papillary muscles (inside the blood they sit in) ---
    {
      id: 'mitral-anterior-leaflet',
      label: 'Anterior mitral leaflet',
      colour: C.valve,
      kind: 'tissue',
      inside: 'lv-cavity',
      mesh: () => openLeaflet(MITRAL_CENTRE, mvAxis, lvU, MV_RADIUS - 2, AML_FROM, AML_FROM + 125, 23, 8.5, 2.5),
    },
    {
      id: 'mitral-posterior-leaflet',
      label: 'Posterior mitral leaflet',
      colour: C.valve,
      kind: 'tissue',
      inside: 'lv-cavity',
      mesh: () => openLeaflet(MITRAL_CENTRE, mvAxis, lvU, MV_RADIUS - 2, AML_FROM + 145, AML_FROM + 340, 14, 10, 2.5),
    },
    {
      id: 'tricuspid-valve',
      label: 'Tricuspid valve',
      colour: C.valve,
      kind: 'tissue',
      inside: 'rv-cavity',
      mesh: () => openLeaflet(TRICUSPID_CENTRE, LV_AXIS, SEPTAL, TV_RADIUS - 1, -150, 150, 17, 8, 1),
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
    const r = lvEndo(t) - 6.5;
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

let cached: Part[] | undefined;

/**
 * Build the model: every part a closed mesh with id, label, colour and
 * kind, in painting order (see the module comment). Deterministic; built
 * once and cached.
 */
export function buildHeartModel(): Part[] {
  if (cached) return cached;
  const out: Part[] = [];
  for (const s of specs()) {
    const part: Part = s.inside === undefined
      ? { id: s.id, label: s.label, colour: s.colour, kind: s.kind, mesh: s.mesh() }
      : { id: s.id, label: s.label, colour: s.colour, kind: s.kind, inside: s.inside, mesh: s.mesh() };
    out.push(part);
  }
  cached = out;
  return out;
}

/** Total triangle count of a set of parts. */
export function triangleCount(parts: readonly Part[]): number {
  return parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0);
}
