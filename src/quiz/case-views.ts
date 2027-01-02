/**
 * The views a case asks for and what each must show to count as found (plan
 * step P4): the second column of docs/fusic-reference.md section 3, judged on
 * the slice of that very heart, never on how close the probe is to a preset.
 * The words name normal structures only, so what is missing gives nothing away.
 */
import type { PlanePoint, SectorSettings } from '../core';
import { DEFAULT_SECTOR, isInSector } from '../core';
import { chamberArea, descendingAorta, ivcDiameter, lvDiameter, rvToLv } from '../pathology';
import type { Slice } from '../slice/geometry';
import { coverageOf, type ViewId } from '../views';

/**
 * How deep every image of every case reaches, mm. The same for all, normal
 * ones too: a deeper image for fluid would give the fluid away.
 */
export const CASE_SECTOR: SectorSettings = Object.freeze({ ...DEFAULT_SECTOR, depthMm: 200 });

/** The four FUSIC views; the subcostal one has two boxes on the form. In exam order. */
export const CASE_VIEWS = Object.freeze(['plax', 'psax-pm', 'a4c', 'subcostal-4c', 'subcostal-ivc'] as const satisfies readonly ViewId[]);
export type CaseViewId = (typeof CASE_VIEWS)[number];

/** Smallest visible area that counts as shown, mm²: chambers, walls and vessels; and the thin leaflets and muscles. */
const LARGE_MM2 = 100;
const THIN_MM2 = 8;

/** What the checks read off a slice. */
interface Look {
  readonly slice: Slice;
  readonly sector: SectorSettings;
  shows(id: string, mm2?: number): boolean;
  /** The middle of a part's cut. */
  middle(id: string): PlanePoint | undefined;
  /** The depth at which a part's cut begins, mm. */
  top(id: string): number;
  /** The shortest distance between the outlines of two parts, mm. */
  gap(a: string, b: string): number;
  /** Length and width of a part's largest cut, mm. */
  size(id: string): { readonly length: number; readonly width: number };
}

interface Need {
  /** As the message names it when it is missing. */
  readonly text: string;
  /** The parts to measure for it, large ones and thin ones: thin ones take a finer grid. */
  readonly parts: readonly string[];
  readonly thin?: boolean;
  /** How the picture lies, not a structure: only asked once every structure is there. */
  readonly lie?: boolean;
  met(l: Look): boolean;
}

const part = (id: string, text: string, mm2 = LARGE_MM2): Need => ({ text, parts: [id], met: (l) => l.shows(id, mm2) });
const all = (ids: readonly string[], text: string, mm2 = THIN_MM2): Need => ({ text, parts: ids, thin: mm2 < LARGE_MM2, met: (l) => ids.every((id) => l.shows(id, mm2)) });
const any = (ids: readonly string[], text: string, mm2 = THIN_MM2): Need => ({ text, parts: ids, thin: mm2 < LARGE_MM2, met: (l) => ids.some((id) => l.shows(id, mm2)) });
const lies = (text: string, met: (l: Look) => boolean): Need => ({ text, parts: [], lie: true, met });

const MITRAL = ['mitral-anterior-leaflet', 'mitral-posterior-leaflet'];
/** Longest a round left ventricle may look: its length over its width. A flattened septum still passes. */
const ROUND = 1.5;
/** Shortest left ventricle in an apical view that is not foreshortened, mm: the model's is 83 mm long. */
const FULL_LENGTH_MM = 70;
/** Shortest stretch of inferior vena cava that is cut along its length, mm. */
const ALONG_MM = 40;
/** Widest gap between two cuts that still join, mm: they meet, or lie tens of millimetres apart. */
const JOINED_MM = 5;
/** How far the line from left atrium to left ventricle may lean with the apex "at the top", degrees. */
const UPRIGHT_DEG = 40;

const nearer = (l: Look, a: string, b: string): boolean => (l.middle(a)?.depth ?? Infinity) < (l.middle(b)?.depth ?? -Infinity);

/** A subcostal image looks through the liver; the short axis at the base cuts the vena cava lengthwise too, but far behind the heart. */
const LIVER_FIRST = lies('liver nearest the probe', (l) => ['ra-cavity', 'rv-cavity', 'ivc-lumen'].every((id) => l.top('liver') < l.top(id)));

const NEEDS: Readonly<Record<CaseViewId, readonly Need[]>> = {
  plax: [
    part('lv-cavity', 'left ventricle'),
    part('iv-septum', 'septum'),
    part('lv-wall', 'back wall of the left ventricle'),
    any(['rv-cavity', 'rvot-lumen'], 'right ventricle in front', LARGE_MM2),
    part('la-cavity', 'left atrium'),
    all(MITRAL, 'both mitral leaflets'),
    all(['aortic-valve'], 'aortic valve'),
    part('aorta-lumen', 'aortic root'),
    // the third column of the reference: without it fluid here cannot be told apart; asked in every case
    { text: 'descending aorta', parts: [], met: (l) => descendingAorta(l.slice)?.every((p) => isInSector(p, l.sector)) ?? false },
    lies('right ventricle nearest the probe', (l) => nearer(l, 'rv-cavity', 'lv-cavity')),
  ],
  'psax-pm': [
    part('lv-cavity', 'left ventricle'),
    all(['papillary-anterolateral', 'papillary-posteromedial'], 'both papillary muscles'),
    part('iv-septum', 'septum'),
    part('rv-cavity', 'right ventricle in front'),
    lies('left ventricle cut round, not long', (l) => l.size('lv-cavity').length <= ROUND * l.size('lv-cavity').width),
  ],
  a4c: [
    part('lv-cavity', 'left ventricle'),
    part('rv-cavity', 'right ventricle'),
    part('la-cavity', 'left atrium'),
    part('ra-cavity', 'right atrium'),
    part('iv-septum', 'septum'),
    any(MITRAL, 'mitral valve'),
    all(['tricuspid-valve'], 'tricuspid valve'),
    lies('apex at the top', (l) => {
      // from below the ribs the right ventricle comes first, however large either is
      if (l.top('lv-cavity') >= l.top('rv-cavity')) return false;
      const [a, v] = [l.middle('la-cavity'), l.middle('lv-cavity')];
      return !!a && !!v && (Math.atan2(Math.abs(a.lateral - v.lateral), a.depth - v.depth) * 180) / Math.PI <= UPRIGHT_DEG;
    }),
    lies('full length of the left ventricle', (l) => l.size('lv-cavity').length >= FULL_LENGTH_MM),
  ],
  'subcostal-4c': [
    part('liver', 'liver'),
    part('rv-cavity', 'right ventricle'),
    part('lv-cavity', 'left ventricle'),
    part('ra-cavity', 'right atrium'),
    part('la-cavity', 'left atrium'),
    part('ia-septum', 'atrial septum', 25),
    any(MITRAL, 'mitral valve'),
    all(['tricuspid-valve'], 'tricuspid valve'),
    LIVER_FIRST,
  ],
  'subcostal-ivc': [
    part('liver', 'liver'),
    // a small one counts as seen too: its length is asked for below
    any(['ivc-lumen'], 'inferior vena cava'),
    { text: 'right atrium, where the vein joins it', parts: ['ra-cavity'], met: (l) => l.shows('ra-cavity') && l.gap('ivc-lumen', 'ra-cavity') <= JOINED_MM && veinMm(l.slice) !== null },
    LIVER_FIRST,
    lies('vena cava cut along its length', (l) => l.size('ivc-lumen').length >= ALONG_MM),
  ],
};

/** The width of the vena cava near the right atrium, mm; `null` where its long cut does not pass there. */
function veinMm(slice: Slice): number | null {
  let mm = veins.get(slice);
  if (mm === undefined) {
    try {
      mm = ivcDiameter(slice).mm;
    } catch {
      mm = null;
    }
    veins.set(slice, mm);
  }
  return mm;
}
/** Asked for more than once a check, and slow for a phone. */
const veins = new WeakMap<Slice, number | null>();

/**
 * Asked of a normal heart at the same pose, so it is the same for every case:
 * a few degrees further on, a normal right ventricle looks large and a large
 * one normal, a wide left ventricle narrow, a weak one vigorous because it
 * moves through the plane, and a normal vena cava small or collapsing.
 * The limits are from a sweep of every image that counts, for every condition
 * (docs/echoview-v2.md, P4): inside them each sign measures on its own side.
 * A short-axis image needs none.
 */
const lvArea = (s: Slice): number => chamberArea(s, 'lv-cavity');
const TRUE_TO_SIZE: Partial<Record<CaseViewId, { readonly text: string; met(normal: Slice): boolean }>> = {
  // in the standard views: 3100 mm² and 46 mm; 0.48; 1300 and 1200 mm²; 19 mm
  plax: { text: 'left ventricle cut through its middle', met: (s) => lvArea(s) >= 2000 && lvDiameter(s).mm >= 41 },
  a4c: { text: 'both ventricles cut through their middle', met: (s) => rvToLv(s) >= 0.42 && rvToLv(s) <= 0.54 },
  'subcostal-4c': { text: 'both ventricles cut through their middle', met: (s) => lvArea(s) >= 900 && chamberArea(s, 'rv-cavity') <= 1300 },
  'subcostal-ivc': { text: 'vena cava cut through its middle', met: (s) => (veinMm(s) ?? 0) >= 17 },
};

export interface ViewCheck {
  readonly found: boolean;
  /** What the image still lacks, in the reference's order: structures, or else the first fault in how it lies. Empty when found. */
  readonly missing: readonly string[];
}

/** Whether a slice of the case's heart shows what the view must show. */
export function checkCaseView(view: CaseViewId, slice: Slice, sector: SectorSettings = CASE_SECTOR): ViewCheck {
  const needs = NEEDS[view];
  const parts = (thin: boolean): string[] => needs.filter((n) => (n.thin ?? false) === thin).flatMap((n) => n.parts);
  const seen = [...coverageOf(slice, sector, 2, parts(false)).parts, ...coverageOf(slice, sector, 1, parts(true)).parts];
  const rings = (id: string): (readonly PlanePoint[])[] => slice.regions.find((r) => r.partId === id)?.polygons.map((p) => p.outer) ?? [];
  const look: Look = {
    slice,
    sector,
    shows: (id, mm2 = LARGE_MM2) => (seen.find((p) => p.partId === id)?.visibleMm2 ?? 0) >= mm2,
    middle(id) {
      const ring = rings(id).flat();
      if (ring.length === 0) return undefined;
      return { lateral: mean(ring.map((p) => p.lateral)), depth: mean(ring.map((p) => p.depth)) };
    },
    top: (id) => Math.min(Infinity, ...rings(id).flat().map((p) => p.depth)),
    gap(a, b) {
      const to = rings(b).flat();
      return Math.min(Infinity, ...rings(a).flat().map((p) => to.reduce((d, q) => Math.min(d, Math.hypot(p.lateral - q.lateral, p.depth - q.depth)), Infinity)));
    },
    size: (id) => rings(id).map(extent).reduce((a, b) => (b.length > a.length ? b : a), { length: 0, width: 0 }),
  };
  const structures = needs.filter((n) => !n.lie && !n.met(look));
  // one fault in how the picture lies at a time: which others there are can depend on the size of a chamber
  const missing = structures.length > 0 ? structures : needs.filter((n) => !n.met(look)).slice(0, 1);
  return { found: missing.length === 0, missing: missing.map((n) => n.text) };
}

function trueToSize(view: CaseViewId, normal: Slice): boolean {
  try {
    return TRUE_TO_SIZE[view]?.met(normal) ?? true;
  } catch {
    return false; // what is measured is not in the image
  }
}

/**
 * What she is told of an image: found or not by the slice of the case's own
 * heart, but what it still needs by a normal heart cut at the same pose. A
 * large chamber reaches into images a normal one does not, so her own heart's
 * list would tell the two apart. Its own words are left for the rare image
 * that only a normal heart would pass. Where a size is judged by eye, the image
 * must also cut a normal heart so that it looks as it is (`TRUE_TO_SIZE`).
 */
export function adviseCaseView(view: CaseViewId, own: Slice, normal: Slice): ViewCheck {
  const mine = checkCaseView(view, own);
  const askew = !trueToSize(view, normal);
  if (mine.found && !askew) return mine;
  const usual = checkCaseView(view, normal);
  if (!usual.found) return usual;
  return askew ? { found: false, missing: [TRUE_TO_SIZE[view]!.text] } : mine;
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** A ring's longest extent over all directions, and the extent across it, mm. */
function extent(ring: readonly PlanePoint[]): { length: number; width: number } {
  const along = (deg: number): number => {
    const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    let [lo, hi] = [Infinity, -Infinity];
    for (const p of ring) {
      const x = p.lateral * c + p.depth * s;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
    return hi - lo;
  };
  let [length, at] = [0, 0];
  for (let deg = 0; deg < 180; deg += 5) if (along(deg) > length) [length, at] = [along(deg), deg];
  return { length, width: along(at + 90) };
}
