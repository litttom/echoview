import type { Conditions } from '../core';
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
  /** Every view listed meets the finding's criterion, at every phase of the beat. */
  readonly shownIn: readonly ShownIn[];
}

export const NAMED_CONDITIONS: readonly NamedCondition[] = Object.freeze([]);

/** One condition by id. */
export function namedCondition(id: string): NamedCondition {
  const c = NAMED_CONDITIONS.find((x) => x.id === id);
  if (!c) throw new Error(`no condition ${id}`);
  return c;
}
