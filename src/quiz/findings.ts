/**
 * The seven questions of the FUSIC report form as the case quiz asks and
 * explains them (plan step P4). Every criterion is docs/fusic-reference.md
 * section 2's; "not FUSIC" marks those FUSIC itself does not give. A new
 * condition (src/pathology) needs nothing here: it says which are "yes".
 */
import { CRITERIA, PERICARDIAL_CASE_MM, PLEURAL_CASE_MM, atDescendingAorta, lvDiameter, pericardialDepth, pleuralBesideHeart, pleuralPart, rvToLv, type Finding, type PleuralSide, type Span } from '../pathology';
import type { Slice } from '../slice/geometry';
import type { CaseViewId } from './case-views';
import { visibleArea } from './visible';

export interface FindingInfo {
  readonly question: string;
  /** What to look for. */
  readonly sign: string;
  readonly criterion: string;
  /**
   * The views it takes to answer: one of each group. Any one view may show
   * fluid; to say there is none, both sides of the chest must be seen.
   */
  readonly needs: readonly (readonly CaseViewId[])[];
  /** The structures to outline in the explanation. */
  readonly parts: readonly string[];
  /** In one sentence, what the image shows when the answer is yes, and when it is no. */
  readonly yes: string;
  readonly no: string;
  /** Where the sign is on a slice, if it can be measured there. `null`: this slice does not show it. */
  readonly locate?: (slice: Slice, view: CaseViewId) => Span | null;
  /** How much of the sign can be seen on a slice, mm², wherever it lies: an image may show it plainly where it cannot be measured. */
  readonly inSight?: (slice: Slice) => number;
  /**
   * What an image of a needed view says by the criterion, whichever heart it
   * is of: cut off its middle, a chamber can measure larger or smaller than it
   * is. Without it, every such image tells the truth.
   */
  readonly reads?: (slice: Slice) => 'yes' | 'no' | 'between';
  /** Where the measured sign lies, in words. */
  readonly where?: (slice: Slice, view: CaseViewId) => string;
}

/** FUSIC's limits: LV wider than this, mm; RV over LV by its two documents, clear only where both agree. */
const LV_WIDE_MM = 60;
const RV_LARGE = [0.6, 2 / 3] as const;
const between = (x: number, no: number, yes: number): 'yes' | 'no' | 'between' => (x > yes ? 'yes' : x <= no ? 'no' : 'between');

const atLeast = (s: Span | null, mm: number): Span | null => (s && s.mm >= mm ? s : null);

/** The deeper of the two sides' fluid, and which side it is on. */
function pleural(slice: Slice, view: CaseViewId): { readonly side: PleuralSide; readonly span: Span } | null {
  if (view === 'plax') {
    const span = atDescendingAorta(slice, pleuralPart('left')).behind;
    return span && { side: 'left', span };
  }
  const [left, right] = [pleuralBesideHeart(slice, 'left'), pleuralBesideHeart(slice, 'right')];
  if (right && right.mm > (left?.mm ?? 0)) return { side: 'right', span: right };
  return left && { side: 'left', span: left };
}

export const FINDING_INFO: Readonly<Record<Finding, FindingInfo>> = {
  'lv-dilated': {
    question: 'LV dilated?',
    sign: 'A large left ventricle at the end of filling.',
    criterion: 'Inner diameter in diastole over 6 cm, measured in PLAX (FUSIC).',
    needs: [['plax', 'a4c']],
    parts: ['lv-cavity'],
    yes: 'The left ventricle is wider than 6 cm at the end of filling.',
    no: 'The left ventricle is well under 6 cm wide at the end of filling.',
    reads: (slice) => between(lvDiameter(slice).mm, CRITERIA.lvDilated.no, LV_WIDE_MM),
  },
  'lv-impaired': {
    question: 'LV significantly impaired?',
    sign: 'Walls that thicken and move less.',
    criterion: 'Walls thicken and move less; the mitral ring moves less than 12 mm towards the apex (FUSIC).',
    needs: [['plax', 'psax-pm', 'a4c']],
    parts: ['lv-wall'],
    yes: 'The walls hardly thicken and the cavity hardly shrinks.',
    no: 'The walls thicken well and the cavity shrinks with every beat.',
  },
  'rv-dilated': {
    question: 'RV dilated?',
    sign: 'A right ventricle that looks nearly as large as the left.',
    criterion: 'RV area more than two-thirds of the LV in A4C (FUSIC).',
    // not the subcostal view: its slant makes a normal RV look nearly as large as the LV
    needs: [['a4c']],
    parts: ['rv-cavity'],
    yes: 'The right ventricle is more than two-thirds the size of the left.',
    no: 'The right ventricle is clearly smaller than the left.',
    reads: (slice) => between(rvToLv(slice), ...RV_LARGE),
  },
  'rv-impaired': {
    question: 'RV significantly impaired?',
    sign: 'A tricuspid ring and free wall that move little.',
    criterion: 'Visual impression; the tricuspid ring moves less than 17 mm towards the apex (FUSIC).',
    needs: [['a4c', 'subcostal-4c']],
    parts: ['rv-wall'],
    yes: 'The tricuspid ring and the free wall hardly move.',
    no: 'The tricuspid ring moves well towards the apex with every beat.',
  },
  'low-preload': {
    question: 'Evidence of low preload?',
    sign: 'A small, collapsing IVC together with a small, vigorous LV.',
    criterion: 'Small, collapsing IVC and small, hyperdynamic ventricles; papillary muscles meet in systole (FUSIC, no numbers given).',
    needs: [['subcostal-ivc'], ['plax', 'psax-pm']],
    parts: ['ivc-lumen', 'lv-cavity'],
    yes: 'The IVC is small and collapses on breathing in, and the left ventricle is small and nearly empties.',
    no: 'The IVC is not small, and the left ventricle does not nearly empty. A normal IVC narrows on breathing in too.',
  },
  'pericardial-fluid': {
    question: 'Pericardial fluid?',
    sign: 'A black layer between the heart and the pericardium.',
    criterion: `An echo-free space between the two layers of the pericardium (not FUSIC, which gives no size). Cases here have ${PERICARDIAL_CASE_MM} mm or more.`,
    needs: [['plax', 'psax-pm', 'a4c', 'subcostal-4c']],
    parts: ['pericardial-fluid'],
    yes: 'A black layer separates the heart from the pericardium.',
    no: 'The pericardium lies close against the heart, with no black layer between them.',
    locate: (slice) => atLeast(pericardialDepth(slice), PERICARDIAL_CASE_MM),
    inSight: (slice) => visibleArea(slice, ['pericardial-fluid']),
    where: (_, view) => (view === 'plax' ? 'It lies in front of the descending aorta, so it is not pleural.' : 'It follows the outline of the heart, inside the pericardium.'),
  },
  'pleural-fluid': {
    question: 'Pleural fluid?',
    sign: 'A black space outside the pericardium.',
    criterion: 'Left: behind the descending aorta in PLAX. Right: beside the right heart in the subcostal view (not FUSIC, which gives no sign).',
    needs: [['plax', 'a4c'], ['subcostal-4c']],
    parts: ['pleural-fluid-left', 'pleural-fluid-right'],
    yes: 'A black space lies outside the pericardium.',
    no: 'There is no black space outside the pericardium on either side.',
    locate: (slice, view) => atLeast(pleural(slice, view)?.span ?? null, PLEURAL_CASE_MM),
    inSight: (slice) => visibleArea(slice, ['pleural-fluid-left', 'pleural-fluid-right']),
    where: (slice, view) =>
      view === 'plax' ? 'It lies behind the descending aorta, so it is left-sided and not pericardial.' : `Here it is beside the ${pleural(slice, view)?.side === 'right' ? 'right' : 'left'} side of the heart.`,
  },
};
