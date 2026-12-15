/**
 * The views report: per preset, its pose, what it shows and whether that
 * matches its expected and excluded structures. Data for the plan's
 * `view-coverage` view and for docs/views-reference.md.
 */
import type { Part } from '../core';
import { buildHeartModel } from '../anatomy';
import { coverageOfPose, isCut, isShown, SHOWN_MIN_MM2, type ViewCoverage } from './coverage';
import { viewPresets, type ViewPreset } from './presets';
import { sliceToSvg } from './svg';

export interface ViewReportRow {
  readonly id: string;
  readonly name: string;
  readonly short: string;
  readonly window: string;
  readonly windowNote: string;
  readonly markerNote: string;
  readonly rotationDeg: number;
  readonly position: readonly number[];
  readonly beam: readonly number[];
  /** Hash for the S1 debug page (`npx vite debug`) that reproduces this slice. */
  readonly debugHash: string;
  readonly expected: readonly { id: string; label: string; visibleMm2: number; ok: boolean }[];
  readonly excluded: readonly { id: string; label: string; cutMm2: number; ok: boolean }[];
  readonly pass: boolean;
  readonly guideline: string;
  readonly image: string;
  /** Small SVG of the slice as a data URL, for the plan page. */
  readonly thumb: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** The debug page's hash for a pose (its beam as azimuth/elevation, `poseFromAngles` rotation). */
export function debugHash(v: ViewPreset): string {
  const [bx, by, bz] = v.pose.beam;
  const q = new URLSearchParams();
  q.set('x', String(r1(v.pose.position[0])));
  q.set('y', String(r1(v.pose.position[1])));
  q.set('z', String(r1(v.pose.position[2])));
  q.set('azimuth', String(r1((Math.atan2(bx, by) * 180) / Math.PI)));
  q.set('elevation', String(r1((Math.asin(bz) * 180) / Math.PI)));
  q.set('rotation', String(r1(v.rotationDeg)));
  q.set('source', 'anatomy');
  return `#${q.toString()}`;
}

export function presetSvg(v: ViewPreset, c: ViewCoverage): string {
  const quiet = c.slice.regions.map((r) => r.partId).filter((id) => id === 'chest' || id === 'pericardium' || id.endsWith('-wall'));
  return sliceToSvg(c.slice, { title: `${v.short}: ${v.name}`, hideLabels: quiet });
}

export function viewsReport(parts: readonly Part[] = buildHeartModel()): { rows: ViewReportRow[]; svgs: Record<string, string> } {
  const labels = new Map(parts.map((p) => [p.id, p.label]));
  const rows: ViewReportRow[] = [];
  const svgs: Record<string, string> = {};
  for (const v of viewPresets(parts)) {
    const c = coverageOfPose(parts, v.pose);
    const get = (id: string) => c.parts.find((p) => p.partId === id);
    const expected = v.expected.map((id) => ({ id, label: labels.get(id) ?? id, visibleMm2: get(id)?.visibleMm2 ?? 0, ok: isShown(c, id, SHOWN_MIN_MM2) }));
    const excluded = v.excluded.map((id) => ({ id, label: labels.get(id) ?? id, cutMm2: get(id)?.cutMm2 ?? 0, ok: !isCut(c, id) }));
    rows.push({
      id: v.id,
      name: v.name,
      short: v.short,
      window: v.window,
      windowNote: v.windowNote,
      markerNote: v.markerNote,
      rotationDeg: r1(v.rotationDeg),
      position: v.pose.position.map(r1),
      beam: v.pose.beam.map((x) => Math.round(x * 1000) / 1000),
      debugHash: debugHash(v),
      expected,
      excluded,
      pass: expected.every((e) => e.ok) && excluded.every((e) => e.ok),
      guideline: v.guideline,
      image: `views/${v.id}.svg`,
      thumb: `data:image/svg+xml,${encodeURIComponent(sliceToSvg(c.slice, { width: 200, height: 168, thumbnail: true }))}`,
    });
    svgs[v.id] = presetSvg(v, c);
  }
  return { rows, svgs };
}
