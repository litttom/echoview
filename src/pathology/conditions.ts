import { DEFAULT_SECTOR, NORMAL_CONDITIONS, withConditions, type ConditionOverrides, type Conditions } from '../core';
import type { ViewId } from '../views';

/**
 * Named conditions (plan steps P2 and P3): each is settings of the one heart model
 * (v2 §4 decision 1), what the FUSIC report form would say about it, and the
 * views that show it. Criteria: docs/fusic-reference.md.
 */

/** The seven questions of the report form, in its order. */
export const FINDINGS = Object.freeze([
  'lv-dilated',
  'lv-impaired',
  'rv-dilated',
  'rv-impaired',
  'low-preload',
  'pericardial-fluid',
  'pleural-fluid',
] as const);
export type Finding = (typeof FINDINGS)[number];

/** A view that shows a condition, and how deep the image must reach for it. */
export interface ShownIn {
  readonly view: ViewId;
  readonly depthMm: number;
}

export interface NamedCondition {
  /** Stable kebab-case id. */
  readonly id: string;
  readonly name: string;
  readonly conditions: Conditions;
  /** The questions answered yes; every other one is no. */
  readonly findings: readonly Finding[];
  /** The views that show the sign. Fluid: each meets the criterion at every phase of the beat, and it may show in others too (docs/anatomy.md, "Fluid"). Ventricles and IVC: how each is measured is in `ventricles.ts`. */
  readonly shownIn: readonly ShownIn[];
}

/** "Extra depth" [L1]: reaches past the descending aorta in a parasternal long-axis view, and to the pleura, mm. */
const DEEP_MM = 200;
const SECTOR_MM = DEFAULT_SECTOR.depthMm;
/** Named by the depth behind the left ventricle in PLAX [moderate 1–1.9 cm, large over 2 cm]; other views cut the layer at a slant and read deeper. */
const pericardial = (id: string, name: string, posteriorMm: number, anteriorMm: number): NamedCondition => ({
  id,
  name,
  conditions: withConditions({ pericardialFluid: { posteriorMm, anteriorMm } }),
  findings: ['pericardial-fluid'],
  shownIn: [
    { view: 'plax', depthMm: DEEP_MM },
    { view: 'subcostal-4c', depthMm: DEEP_MM },
    { view: 'a4c', depthMm: SECTOR_MM },
    { view: 'psax-pm', depthMm: SECTOR_MM },
  ],
});

const inViews = (...views: readonly ViewId[]): ShownIn[] => views.map((view) => ({ view, depthMm: SECTOR_MM }));
/** A dilated RV presses on the LV, which fills a little less. A flat septum supports the finding; it is not the finding. */
const rvDilated = (id: string, name: string, o: ConditionOverrides, ...alsoIn: readonly ViewId[]): NamedCondition => ({
  id,
  name,
  conditions: withConditions(o),
  findings: ['rv-dilated'],
  // not the subcostal view: its slant makes a normal RV look nearly as large as the LV
  shownIn: inViews('a4c', ...alsoIn),
});

export const NAMED_CONDITIONS: readonly NamedCondition[] = Object.freeze([
  { id: 'normal', name: 'Normal heart', conditions: NORMAL_CONDITIONS, findings: [], shownIn: [] },
  pericardial('pericardial-effusion-moderate', 'Moderate pericardial effusion', 15, 12),
  pericardial('pericardial-effusion-large', 'Large pericardial effusion', 24, 16),
  {
    id: 'pleural-effusion-left',
    name: 'Left pleural effusion',
    conditions: withConditions({ pleuralFluid: { leftMm: 22 } }),
    findings: ['pleural-fluid'],
    shownIn: [
      { view: 'plax', depthMm: DEEP_MM },
      { view: 'a4c', depthMm: DEEP_MM },
    ],
  },
  {
    id: 'pleural-effusion-right',
    name: 'Right pleural effusion',
    conditions: withConditions({ pleuralFluid: { rightMm: 25 } }),
    findings: ['pleural-fluid'],
    shownIn: [{ view: 'subcostal-4c', depthMm: DEEP_MM }],
  },
  {
    id: 'lv-dilated',
    name: 'Dilated left ventricle',
    // its septum bulges into the RV, which has to give way
    conditions: withConditions({ lv: { size: 1.45 }, rv: { size: 0.93 } }),
    findings: ['lv-dilated'],
    shownIn: inViews('plax', 'a4c', 'psax-pm'),
  },
  {
    id: 'lv-impaired',
    name: 'Significantly impaired left ventricle',
    // the RV just clears the TAPSE limit (18.01 of 18 mm); any more travel and the septa part at the crux (tests/anatomy/joins.test.ts)
    conditions: withConditions({ lv: { inward: 0.32, lengthwise: 0.48 }, rv: { lengthwise: 1.01 } }),
    findings: ['lv-impaired'],
    shownIn: inViews('a4c', 'plax', 'psax-pm'),
  },
  rvDilated('rv-dilated', 'Dilated right ventricle', { rv: { size: 1.65, lengthwise: 1.1 }, lv: { size: 0.92 } }),
  // volume overload: flat in diastole only; pressure overload: in systole too [RH]
  rvDilated('rv-dilated-volume', 'Dilated right ventricle, septum flat in diastole', { rv: { size: 1.55, lengthwise: 1.05 }, lv: { inward: 1.1 }, septum: { diastole: 1 } }, 'psax-pm'),
  rvDilated('rv-dilated-pressure', 'Dilated right ventricle, septum flat throughout', { rv: { size: 1.55, lengthwise: 1.05 }, septum: { diastole: 1, systole: 1 } }, 'psax-pm'),
  {
    id: 'rv-impaired',
    name: 'Significantly impaired right ventricle',
    conditions: withConditions({ rv: { inward: 0.3, lengthwise: 0.25 } }),
    findings: ['rv-impaired'],
    shownIn: inViews('a4c', 'subcostal-4c'),
  },
  {
    id: 'low-preload',
    name: 'Low preload',
    conditions: withConditions({ lv: { size: 0.86, inward: 1.32 }, rv: { size: 0.84, inward: 1.1, lengthwise: 0.9 }, ivc: { size: 0.45, collapse: 0.7 } }),
    findings: ['low-preload'],
    shownIn: inViews('subcostal-ivc', 'psax-pm', 'plax'),
  },
]);

/** One condition by id. */
export function namedCondition(id: string): NamedCondition {
  const c = NAMED_CONDITIONS.find((x) => x.id === id);
  if (!c) throw new Error(`no condition ${id}`);
  return c;
}
