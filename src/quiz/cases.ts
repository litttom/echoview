/**
 * Cases (plan step P4): picking the hidden heart, and marking the seven
 * answers. The truth comes from the condition (src/pathology), whether it
 * could be judged from the images she found. No DOM here.
 */
import { FINDINGS, NAMED_CONDITIONS, type Finding, type NamedCondition, type Span } from '../pathology';
import type { Slice } from '../slice/geometry';
import { CASE_VIEWS, type CaseViewId } from './case-views';
import { FINDING_INFO } from './findings';
import { seededRandom } from './questions';

/** Share of cases with a normal heart: knowing normal is the core of it. */
export const NORMAL_SHARE = 0.4;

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
 * `unsupported`: yes or no without an image that shows it.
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

/** The found views that show the sign, best first. */
function showing(finding: Finding, found: FoundViews): CaseViewId[] {
  const { locate } = FINDING_INFO[finding];
  if (!locate) return [];
  return [...found]
    .map(([view, slice]): [CaseViewId, Span | null] => [view, locate(slice, view)])
    .filter((x): x is [CaseViewId, Span] => x[1] !== null)
    .sort(([a], [b]) => CASE_VIEWS.indexOf(a) - CASE_VIEWS.indexOf(b))
    .map(([view]) => view);
}

export function markCase(condition: NamedCondition, found: FoundViews, answers: Readonly<Record<Finding, CaseAnswer>>): CaseResult {
  const findings = FINDINGS.map((finding): FindingResult => {
    const { needs, locate } = FINDING_INFO[finding];
    const truth = condition.findings.includes(finding) ? 'yes' : 'no';
    const given = answers[finding];
    // a measured sign counts from the images that show it; anything else takes the views the reference names
    const visible = truth === 'yes' && locate ? showing(finding, found) : needs.flat().filter((v) => found.has(v));
    const assessable = truth === 'yes' && locate ? visible.length > 0 : needs.every((group) => group.some((v) => found.has(v)));
    const mark: Mark = assessable ? (given === truth ? 'right' : 'wrong') : given === 'unable' ? 'fair' : 'unsupported';
    const listed = truth === 'yes' ? condition.shownIn.map((s) => s.view).filter(isCaseView) : [];
    // of her own views, one the condition lists first
    const best = listed.find((v) => visible.includes(v)) ?? (truth === 'yes' && !assessable ? listed[0] : undefined) ?? visible[0] ?? needs[0]![0]!;
    return { finding, truth, given, mark, view: best, own: found.has(best) && (truth === 'no' || visible.includes(best)) };
  });
  return {
    findings,
    right: findings.filter((f) => f.mark === 'right').length,
    answerable: findings.filter((f) => f.mark === 'right' || f.mark === 'wrong').length,
  };
}
