import { nearestView, type ControlPreset } from '../controls';
import type { ProbePose } from '../core';
import { VIEW_IDS, type ViewId } from '../views';

/**
 * The join between the views (plan step M1), as pure functions the shell and
 * the tests share: the top View row's buttons, which of them is selected for
 * a probe pose, and what a tap on a structure does to the highlight.
 */

/** Button text of the View row (two short lines at most); the full name is the button's accessible name. */
export const VIEW_BUTTON_TEXT: Readonly<Record<ViewId, string>> = Object.freeze({
  plax: 'PLAX',
  'psax-av': 'PSAX AV',
  'psax-mv': 'PSAX MV',
  'psax-pm': 'PSAX PM',
  'psax-apex': 'PSAX apex',
  a4c: 'A4C',
  a5c: 'A5C',
  a2c: 'A2C',
  a3c: 'A3C',
  'subcostal-4c': 'SC 4C',
  'subcostal-ivc': 'SC IVC',
  suprasternal: 'SSN',
});

export interface ViewButton {
  readonly id: ViewId;
  readonly text: string;
  readonly name: string;
}

/** The View row: every preset, in exam order. */
export function viewButtons(presets: readonly { readonly id: ViewId; readonly name: string }[]): ViewButton[] {
  return VIEW_IDS.map((id) => {
    const p = presets.find((x) => x.id === id);
    if (!p) throw new Error(`EchoView: no preset ${id}`);
    return { id, text: VIEW_BUTTON_TEXT[id], name: p.name };
  });
}

/** Angles and distance under which a pose counts as "on" a preset (the readout's "on view"). */
export const ON_VIEW = Object.freeze({ deg: 0.5, mm: 1 });

/** The preset the probe is on now, or `null` once the controls moved it off every preset. */
export function selectedView(pose: ProbePose, presets: readonly ControlPreset[]): ViewId | null {
  const n = nearestView(pose, presets);
  return n && n.offDeg < ON_VIEW.deg && n.distanceMm < ON_VIEW.mm ? n.preset.id : null;
}

/**
 * The highlight after a tap: the tapped structure, or nothing when the tap
 * hit nothing or the structure that is already highlighted (tap again to
 * clear).
 */
export function nextHighlight(current: string | null, picked: string | undefined): string | null {
  if (picked === undefined || picked === current) return null;
  return picked;
}
