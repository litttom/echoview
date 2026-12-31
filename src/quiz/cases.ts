/**
 * Cases (plan step P4): picking the hidden heart, and marking the seven
 * answers. The truth comes from the condition (src/pathology), whether it
 * could be judged from the images she found. No DOM here.
 */
import { FINDINGS, NAMED_CONDITIONS, type Finding, type NamedCondition } from '../pathology';
import type { Slice } from '../slice/geometry';
import { CASE_VIEWS, type CaseViewId } from './case-views';
import { FINDING_INFO } from './findings';
import { seededRandom } from './questions';

/** Share of cases with a normal heart: knowing normal is the core of it. */
export const NORMAL_SHARE = 0.4;

/** How far off its standard view the probe lands at a window, degrees either way: far enough that no view is found before she moves it, but not so far that it meets another. */
export const LANDING = Object.freeze({ rotation: [45, 52], tilt: [8, 14] } as const);

/** Keeps the landing's random numbers apart from the ones that draw the case. */
const LANDING_STREAM = 0x5bd1e995;

/**
 * Where the probe lands, a new place each time. The angles show on screen, so they must say nothing about the heart
 * `drawCase` picks for the same seed.
 */
export function landings(seed: number): () => { readonly rotationDeg: number; readonly tiltDeg: number } {
  const rand = seededRandom(Math.imul(seed ^ LANDING_STREAM, 0x9e3779b1) >>> 0);
  const either = ([from, to]: readonly [number, number]): number => (rand() < 0.5 ? -1 : 1) * Math.round(from + rand() * (to - from));
  return () => ({ rotationDeg: either(LANDING.rotation), tiltDeg: either(LANDING.tilt) });
}

/** The hidden heart of a case. Each case is drawn afresh, so the last one says nothing about the next. */
export function drawCase(seed: number, pool: readonly NamedCondition[] = NAMED_CONDITIONS): NamedCondition {
  const rand = seededRandom(seed);
  const normal = pool.filter((c) => c.findings.length === 0);
  const ill = pool.filter((c) => c.findings.length > 0);
  const from = ill.length === 0 || (normal.length > 0 && rand() < NORMAL_SHARE) ? normal : ill;
  return from[Math.floor(rand() * from.length)]!;
}

export const ANSWERS = Object.freeze(['yes', 'no', 'unable'] as const);
export type CaseAnswer = (typeof ANSWERS)[number];
export type FoundViews = ReadonlyMap<CaseViewId, Slice>;

/**
 * `right`: a point. `wrong`: the images could answer it and the answer was
 * not that. `fair`: "unable to assess", and the images indeed could not.
 * An image cut so far off its middle that a chamber measures wrong is no help.
 * `unsupported`: yes or no without an image that shows it. When a sign is only
 * partly in sight, yes is right, but she need not have dared to say so.
 */
export type Mark = 'right' | 'wrong' | 'fair' | 'unsupported';

export interface FindingResult {
  readonly finding: Finding;
  readonly truth: 'yes' | 'no';
  readonly given: CaseAnswer;
  readonly mark: Mark;
  /** The view to explain it on: one she found if that shows it. */
  readonly view: CaseViewId;
  /** Whether she found that view. */
  readonly own: boolean;
}

export interface CaseResult {
  readonly findings: readonly FindingResult[];
  readonly right: number;
  /** Questions her images could answer. */
  readonly answerable: number;
}

const isCaseView = (id: string): id is CaseViewId => (CASE_VIEWS as readonly string[]).includes(id);

/** Area of a sign in sight that nobody should miss, and that is enough to call it seen, mm². A measured sign is clear at any size. */
const CLEAR_MM2 = 1500;
const SOME_MM2 = 500;

/** The found views that show the sign: measured, clear without that, or partly in sight. */
function showing(finding: Finding, found: FoundViews): readonly [measured: CaseViewId[], clear: CaseViewId[], some: CaseViewId[]] {
  const { locate, inSight } = FINDING_INFO[finding];
  const by: [CaseViewId[], CaseViewId[], CaseViewId[]] = [[], [], []];
  for (const view of CASE_VIEWS) {
    const slice = found.get(view);
    if (!slice) continue;
    if (locate?.(slice, view)) by[0].push(view);
    else {
      const area = inSight?.(slice) ?? 0;
      if (area >= CLEAR_MM2) by[1].push(view);
      else if (area >= SOME_MM2) by[2].push(view);
    }
  }
  return by;
}

export function markCase(condition: NamedCondition, found: FoundViews, answers: Readonly<Record<Finding, CaseAnswer>>): CaseResult {
  const findings = FINDINGS.map((finding): FindingResult => {
    const { needs, locate, reads } = FINDING_INFO[finding];
    const truth = condition.findings.includes(finding) ? 'yes' : 'no';
    const given = answers[finding];
    const bySign = truth === 'yes' && locate !== undefined;
    // a sign to be located counts from the images that show it; anything else takes the views the reference names, unless the image misleads
    const says = (v: CaseViewId) => (!found.has(v) ? null : reads ? reads(found.get(v)!) : truth);
    const [measured, clear, some] = bySign ? showing(finding, found) : [needs.flat().filter((v) => says(v) === truth), [], []];
    const assessable = bySign ? measured.length + clear.length > 0 : needs.every((group) => group.some((v) => says(v) === truth));
    const partly = bySign ? some.length > 0 : needs.flat().some((v) => says(v) === 'between');
    const spotted = !assessable && given === truth && partly;
    const mark: Mark = assessable || spotted ? (given === truth ? 'right' : 'wrong') : given === 'unable' ? 'fair' : 'unsupported';
    const visible = [measured, clear, spotted ? some : []].find((v) => v.length > 0) ?? [];
    const listed = truth === 'yes' ? condition.shownIn.map((s) => s.view).filter(isCaseView) : [];
    // of her own views, one the condition lists first
    const best = listed.find((v) => visible.includes(v)) ?? (truth === 'yes' && !assessable && !spotted ? listed[0] : undefined) ?? visible[0] ?? needs[0]![0]!;
    return { finding, truth, given, mark, view: best, own: visible.includes(best) };
  });
  return {
    findings,
    right: findings.filter((f) => f.mark === 'right').length,
    answerable: findings.filter((f) => f.mark === 'right' || f.mark === 'wrong').length,
  };
}
