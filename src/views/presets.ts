/**
 * The standard TTE views (plan step A2) as data: window, probe pose (built
 * with `poseFromAngles` from anatomical aims on the model), index-marker
 * direction, and the structures each view must and must not show.
 * Checked against: Mitchell C, et al. Guidelines for performing a
 * comprehensive transthoracic echocardiographic examination in adults
 * (ASE). J Am Soc Echocardiogr 2019;32:1-64. See docs/views-reference.md.
 */
import { add, normalize, rotateAboutAxis, scale, sub, type Part, type ProbePose, type Vec3 } from '../core';
import {
  AORTA_CENTRELINE,
  AORTIC_VALVE,
  IVC_CENTRELINE,
  LV_AXIS,
  LV_BASE,
  MITRAL_CENTRE,
  TRICUSPID_CENTRE,
  buildHeartModel,
  vertexCentroid,
} from '../anatomy';
import { aimedPose, inPlane, orient, planeNormal, skinAlong, skinInPlane, skinPoint, type AimedPose } from './construct';

export type EchoWindow = 'parasternal' | 'apical' | 'subcostal' | 'suprasternal';

export type ViewId =
  | 'plax'
  | 'psax-av'
  | 'psax-mv'
  | 'psax-pm'
  | 'psax-apex'
  | 'a4c'
  | 'a5c'
  | 'a2c'
  | 'a3c'
  | 'subcostal-4c'
  | 'subcostal-ivc'
  | 'suprasternal';

export interface ViewPreset {
  readonly id: ViewId;
  /** Full name, as the guideline names the view. */
  readonly name: string;
  /** Short name for buttons and readouts. */
  readonly short: string;
  readonly window: EchoWindow;
  /** Where the probe sits on the chest, in words. */
  readonly windowNote: string;
  /** Where the index marker points, in words (clock face as seen facing the patient). */
  readonly markerNote: string;
  readonly pose: ProbePose;
  /** The index-marker rotation the pose was built with (`poseFromAngles`), degrees. */
  readonly rotationDeg: number;
  /** Part ids the view must show (visible in the sector). */
  readonly expected: readonly string[];
  /** Part ids the view must not cut anywhere in the sector. */
  readonly excluded: readonly string[];
  /** What the guideline says the view shows, in our words. */
  readonly guideline: string;
}

/** Order in which the views are listed (the usual order of a comprehensive exam). */
export const VIEW_IDS: readonly ViewId[] = [
  'plax',
  'psax-av',
  'psax-mv',
  'psax-pm',
  'psax-apex',
  'a4c',
  'a5c',
  'a2c',
  'a3c',
  'subcostal-4c',
  'subcostal-ivc',
  'suprasternal',
];

interface Ctx {
  readonly chest: Part['mesh'];
  readonly part: (id: string) => Part;
}

type Spec = Omit<ViewPreset, 'pose' | 'rotationDeg'> & { readonly aim: (c: Ctx) => AimedPose };

const LEFT: Vec3 = [1, 0, 0];
const SUPERIOR: Vec3 = [0, 0, 1];
const along = (t: number): Vec3 => add(LV_BASE, scale(LV_AXIS, t));
const mid = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);
const lerp = (a: Vec3, b: Vec3, k: number): Vec3 => add(a, scale(sub(b, a), k));
const tOf = (p: Vec3): number => {
  const d = sub(p, LV_BASE);
  return d[0] * LV_AXIS[0] + d[1] * LV_AXIS[1] + d[2] * LV_AXIS[2];
};

/** The parasternal long-axis plane: the LV long axis and the aortic valve. Its normal points to the patient's left. */
const PLAX_NORMAL: Vec3 = orient(planeNormal(LV_BASE, along(60), AORTIC_VALVE), LEFT);
/** Height of the PLAX window on the chest (4th intercostal space), mm above the xiphisternal junction. */
const PLAX_Z = 70;

/** A parasternal window: the left-parasternal chest-wall point at height `z` that lies in the PLAX plane. */
const parasternalSkin = (c: Ctx, z: number): Vec3 => skinInPlane(c.chest, LV_BASE, PLAX_NORMAL, z, -10, 80);

/**
 * A parasternal short-axis pose: from the parasternal window at height `z`,
 * the beam aimed at `centre`, the marker across the PLAX plane to the
 * patient's left (PLAX rotated 90° clockwise).
 */
function psaxAt(c: Ctx, z: number, centre: Vec3): AimedPose {
  const p = parasternalSkin(c, z);
  return aimedPose(p, sub(centre, p), PLAX_NORMAL);
}

/** Height of the suprasternal window, mm: the model has no neck, so the notch is taken 25 mm above the top of the manubrium (175). */
const SUPRASTERNAL_Z = 200;

/** The apical window: where the LV long axis, carried past the apex, meets the chest wall. */
const apicalSkin = (c: Ctx): Vec3 => skinAlong(c.chest, along(70), LV_AXIS);
/** The subcostal window: below the xiphisternum, just right of the midline. */
const subcostalSkin = (c: Ctx): Vec3 => skinPoint(c.chest, -5, -60);

/** Apical four-chamber: the apex, the mitral and the tricuspid valve in one plane. */
function a4c(c: Ctx): AimedPose {
  const p = apicalSkin(c);
  const n = planeNormal(p, MITRAL_CENTRE, TRICUSPID_CENTRE);
  return aimedPose(p, sub(mid(MITRAL_CENTRE, TRICUSPID_CENTRE), p), inPlane(sub(MITRAL_CENTRE, TRICUSPID_CENTRE), n));
}

const SPECS: readonly Spec[] = [
  {
    id: 'plax',
    name: 'Parasternal long-axis',
    short: 'PLAX',
    window: 'parasternal',
    windowNote: 'Left sternal border, 3rd-4th intercostal space',
    markerNote: "Towards the right shoulder (about 10 o'clock)",
    expected: ['lv-cavity', 'iv-septum', 'lv-wall', 'rv-cavity', 'la-cavity', 'aorta-lumen', 'aortic-valve', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet'],
    excluded: ['ra-cavity', 'tricuspid-valve', 'pulmonary-valve', 'svc-lumen', 'ivc-lumen'],
    guideline:
      'RV (anterior), interventricular septum and LV inferolateral wall, LV cavity, mitral valve (both leaflets), LV outflow tract, aortic valve and root, left atrium; the descending aorta often in cross-section behind the LA. The right atrium is not in this plane.',
    aim: (c) => {
      const p = parasternalSkin(c, PLAX_Z);
      return aimedPose(p, sub(along(15), p), scale(LV_AXIS, -1));
    },
  },
  {
    id: 'psax-av',
    name: 'Parasternal short-axis, aortic valve level',
    short: 'PSAX AV',
    window: 'parasternal',
    windowNote: 'Upper left sternal border, 2nd-3rd intercostal space, one interspace above PLAX; from PLAX rotate 90° clockwise. On this model the PLAX line meets the chest wall here 5 mm left of the midline, over the sternal edge (no bone is modelled)',
    markerNote: "Towards the left shoulder (about 2 o'clock)",
    expected: ['aortic-valve', 'la-cavity', 'ra-cavity', 'tricuspid-valve', 'rvot-lumen', 'pulmonary-valve', 'pa-lumen'],
    excluded: ['lv-cavity', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet', 'papillary-anterolateral', 'papillary-posteromedial'],
    guideline:
      'Aortic valve en face in the centre, with the left atrium behind it, the right atrium and tricuspid valve to its left on screen, and the RV outflow tract curving over the front to the pulmonary valve on the right.',
    aim: (c) => {
      // the basal short-axis plane through the aortic and tricuspid valves, from one interspace above PLAX
      const p = parasternalSkin(c, PLAX_Z + 20);
      // (a few mm on the atrial side of the valve planes, clear of the LV base)
      const av = add(AORTIC_VALVE, scale(LV_AXIS, -3.5));
      const tv = add(TRICUSPID_CENTRE, scale(LV_AXIS, -6.5));
      const n = planeNormal(p, av, tv);
      return aimedPose(p, sub(av, p), inPlane(sub(av, tv), n));
    },
  },
  {
    id: 'psax-mv',
    name: 'Parasternal short-axis, mitral valve level',
    short: 'PSAX MV',
    window: 'parasternal',
    windowNote: 'Left sternal border, 4th intercostal space; from PSAX AV tilt towards the apex',
    markerNote: "Towards the left shoulder (about 2 o'clock)",
    expected: ['lv-cavity', 'lv-wall', 'iv-septum', 'rv-cavity', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet'],
    excluded: ['aortic-valve', 'la-cavity', 'ra-cavity', 'papillary-anterolateral', 'papillary-posteromedial'],
    guideline: 'Round LV with both mitral leaflets ("fish mouth") inside, the septum, and the RV as a crescent in front and to the left on screen.',
    aim: (c) => psaxAt(c, PLAX_Z, along(14)),
  },
  {
    id: 'psax-pm',
    name: 'Parasternal short-axis, papillary muscle level',
    short: 'PSAX PM',
    window: 'parasternal',
    windowNote: 'Left sternal border, 4th-5th intercostal space; from PSAX MV tilt further towards the apex',
    markerNote: "Towards the left shoulder (about 2 o'clock)",
    expected: ['lv-cavity', 'lv-wall', 'iv-septum', 'rv-cavity', 'papillary-anterolateral', 'papillary-posteromedial'],
    excluded: ['mitral-anterior-leaflet', 'mitral-posterior-leaflet', 'aortic-valve', 'la-cavity', 'ra-cavity'],
    guideline: 'Round LV at mid-ventricle with both papillary muscles (anterolateral and posteromedial), the septum, and the RV crescent in front.',
    aim: (c) => psaxAt(c, PLAX_Z - 15, along(tOf(mid(vertexCentroid(c.part('papillary-anterolateral').mesh), vertexCentroid(c.part('papillary-posteromedial').mesh))))),
  },
  {
    id: 'psax-apex',
    name: 'Parasternal short-axis, apical level',
    short: 'PSAX apex',
    window: 'parasternal',
    windowNote: 'One intercostal space lower and more lateral than PSAX PM, towards the apex',
    markerNote: "Towards the left shoulder (about 2 o'clock)",
    expected: ['lv-cavity', 'lv-wall'],
    excluded: ['papillary-anterolateral', 'papillary-posteromedial', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet', 'la-cavity', 'ra-cavity', 'aortic-valve'],
    guideline: 'Small round LV cavity near the apex, beyond the papillary muscles; little or no RV.',
    aim: (c) => psaxAt(c, PLAX_Z - 30, along(66)),
  },
  {
    id: 'a4c',
    name: 'Apical four-chamber',
    short: 'A4C',
    window: 'apical',
    windowNote: 'Over the LV apex, 5th intercostal space near the anterior axillary line',
    markerNote: "Towards the patient's left (about 3 o'clock)",
    expected: ['lv-cavity', 'rv-cavity', 'la-cavity', 'ra-cavity', 'iv-septum', 'ia-septum', 'mitral-anterior-leaflet', 'tricuspid-valve'],
    excluded: ['aortic-valve', 'pulmonary-valve', 'rvot-lumen'],
    guideline:
      'All four chambers with the apex at the top: LV and LA on the screen right, RV and RA on the left, the interventricular and interatrial septa in the middle, mitral and tricuspid valves (the tricuspid slightly nearer the apex). No LV outflow tract or aortic valve.',
    aim: a4c,
  },
  {
    id: 'a5c',
    name: 'Apical five-chamber',
    short: 'A5C',
    window: 'apical',
    windowNote: 'As A4C, tilted anteriorly',
    markerNote: "Towards the patient's left (about 3 o'clock)",
    expected: ['lv-cavity', 'rv-cavity', 'la-cavity', 'ra-cavity', 'aortic-valve', 'aorta-lumen', 'iv-septum'],
    excluded: ['pulmonary-valve', 'ivc-lumen'],
    guideline: 'A4C tilted anteriorly until the LV outflow tract and aortic valve open in the middle of the image (the "fifth chamber"), with LV, RV and atria still in view.',
    aim: (c) => {
      // tilted anteriorly 72.5% of the way from the crux to the aortic valve, turned 19.4° clockwise to keep the atria
      const p = apicalSkin(c);
      const beam = normalize(sub(lerp(mid(MITRAL_CENTRE, TRICUSPID_CENTRE), AORTIC_VALVE, 0.725), p));
      return aimedPose(p, beam, rotateAboutAxis(a4c(c).pose.marker, beam, 19.4));
    },
  },
  {
    id: 'a2c',
    name: 'Apical two-chamber',
    short: 'A2C',
    window: 'apical',
    windowNote: 'Over the LV apex; from A4C rotate about 60° counterclockwise',
    markerNote: "Towards the head and left shoulder (about 12-1 o'clock)",
    expected: ['lv-cavity', 'lv-wall', 'la-cavity', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet'],
    excluded: ['rv-cavity', 'ra-cavity', 'tricuspid-valve', 'aortic-valve', 'iv-septum'],
    guideline: 'LV and LA only: the LV inferior wall on the screen left, the anterior wall on the right, and the mitral valve. No right heart and no outflow tract.',
    aim: (c) => {
      const p = apicalSkin(c);
      const beam = normalize(sub(MITRAL_CENTRE, p));
      return aimedPose(p, beam, rotateAboutAxis(a4c(c).pose.marker, beam, -60));
    },
  },
  {
    id: 'a3c',
    name: 'Apical three-chamber (apical long-axis)',
    short: 'A3C',
    window: 'apical',
    windowNote: 'Over the LV apex; from A2C rotate about 60° further counterclockwise',
    markerNote: "Towards the right shoulder (about 11 o'clock)",
    expected: ['lv-cavity', 'la-cavity', 'aortic-valve', 'aorta-lumen', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet'],
    excluded: ['ra-cavity', 'tricuspid-valve', 'pulmonary-valve'],
    guideline: 'LV, LA, mitral valve, and the LV outflow tract with the aortic valve and root on the screen right: the parasternal long-axis seen from the apex (anteroseptal and inferolateral walls).',
    aim: (c) => {
      const p = apicalSkin(c);
      const n = planeNormal(p, MITRAL_CENTRE, AORTIC_VALVE);
      return aimedPose(p, sub(mid(MITRAL_CENTRE, AORTIC_VALVE), p), inPlane(sub(AORTIC_VALVE, MITRAL_CENTRE), n));
    },
  },
  {
    id: 'subcostal-4c',
    name: 'Subcostal four-chamber',
    short: 'Subcostal 4C',
    window: 'subcostal',
    windowNote: 'Below the xiphisternum, probe flat, beam towards the left shoulder',
    markerNote: "Towards the patient's left (about 3 o'clock)",
    expected: ['liver', 'rv-cavity', 'ra-cavity', 'lv-cavity', 'la-cavity', 'iv-septum', 'ia-septum', 'tricuspid-valve'],
    excluded: ['pulmonary-valve', 'aortic-valve'],
    guideline: 'Liver in the near field, then the RV, with the four chambers lying across the screen and the interatrial and interventricular septa nearly perpendicular to the beam.',
    aim: (c) => {
      const p = subcostalSkin(c);
      const n = planeNormal(p, MITRAL_CENTRE, TRICUSPID_CENTRE);
      return aimedPose(p, sub(mid(MITRAL_CENTRE, TRICUSPID_CENTRE), p), inPlane(sub(MITRAL_CENTRE, TRICUSPID_CENTRE), n));
    },
  },
  {
    id: 'subcostal-ivc',
    name: 'Subcostal inferior vena cava',
    short: 'Subcostal IVC',
    window: 'subcostal',
    windowNote: 'Below the xiphisternum; from subcostal 4C rotate counterclockwise about 90° until the IVC opens along its length',
    markerNote: "Towards the head (about 12 o'clock)",
    expected: ['liver', 'ivc-lumen', 'ra-cavity'],
    excluded: ['lv-cavity', 'mitral-anterior-leaflet', 'mitral-posterior-leaflet', 'aortic-valve', 'pulmonary-valve'],
    guideline: 'Long axis of the IVC running through the liver into the right atrium (with the hepatic veins, not modelled).',
    aim: (c) => {
      const p = subcostalSkin(c);
      const n = planeNormal(p, IVC_CENTRELINE[0]!, IVC_CENTRELINE[2]!);
      return aimedPose(p, sub(IVC_CENTRELINE[1]!, p), orient(inPlane(SUPERIOR, n), SUPERIOR));
    },
  },
  {
    id: 'suprasternal',
    name: 'Suprasternal long-axis (aortic arch)',
    short: 'Suprasternal',
    window: 'suprasternal',
    windowNote: 'In the suprasternal notch, beam down and back',
    markerNote: "Towards the left shoulder and back (about 1 o'clock)",
    expected: ['aorta-lumen', 'rpa-lumen'],
    excluded: ['lv-cavity', 'rv-cavity', 'ra-cavity', 'mitral-anterior-leaflet', 'tricuspid-valve'],
    guideline: 'The aortic arch: ascending aorta on the screen left, the arch across the top, the descending aorta on the right, and the right pulmonary artery in cross-section under the arch.',
    aim: (c) => {
      // the plane through the notch, the ascending aorta and the far (posterior, left) side of the arch
      const p = skinPoint(c.chest, 0, SUPRASTERNAL_Z);
      const asc = AORTA_CENTRELINE[4]!;
      const arch = AORTA_CENTRELINE[6]!;
      const n = planeNormal(p, asc, arch);
      return aimedPose(p, sub(mid(asc, arch), p), inPlane(sub(arch, asc), n));
    },
  },
];

let cache: { parts: readonly Part[]; presets: readonly ViewPreset[] } | undefined;

let standard: readonly ViewPreset[] | undefined;

/**
 * The presets, in `VIEW_IDS` order, built on the given rest model. They belong
 * to the normal heart at end-diastole (`REST_STATE`) and never change with the
 * heart's state. Without a model: the standard ones, built on first use.
 */
export function viewPresets(parts?: readonly Part[]): readonly ViewPreset[] {
  if (!parts) return (standard ??= viewPresets(buildHeartModel()));
  if (cache && cache.parts === parts) return cache.presets;
  const byId = new Map(parts.map((p) => [p.id, p]));
  const part = (id: string): Part => {
    const p = byId.get(id);
    if (!p) throw new Error(`view presets: no part ${id}`);
    return p;
  };
  const ctx: Ctx = { chest: part('chest').mesh, part };
  const presets = SPECS.map(({ aim, ...spec }) => {
    const { pose, rotationDeg } = aim(ctx);
    return Object.freeze({ ...spec, pose, rotationDeg });
  });
  cache = { parts, presets };
  return presets;
}

/** One preset by id. */
export function viewPreset(id: ViewId, parts?: readonly Part[]): ViewPreset {
  const p = viewPresets(parts).find((v) => v.id === id);
  if (!p) throw new Error(`no view preset ${id}`);
  return p;
}
