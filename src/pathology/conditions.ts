import { DEFAULT_SECTOR, NORMAL_CONDITIONS, withConditions, type Conditions } from '../core';
import type { ViewId } from '../views';

/**
 * Named conditions (plan step P2): each is settings of the one heart model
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
  /** Every view listed meets the finding's criterion, at every phase of the beat. Fluid may show in others too (docs/anatomy.md, "Fluid"). */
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
]);

/** One condition by id. */
export function namedCondition(id: string): NamedCondition {
  const c = NAMED_CONDITIONS.find((x) => x.id === id);
  if (!c) throw new Error(`no condition ${id}`);
  return c;
}
