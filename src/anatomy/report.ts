/**
 * Facts about the built model, for the plan's `anatomy-parts` view and the
 * docs: part list with groups and triangle counts, budget, schema result.
 * Regenerate the view data with:
 *   npx vite-node src/anatomy/report-cli.ts > docs/echoview-v1.views/anatomy-parts/data.json
 */
import { validateParts, type Part } from '../core';
import { MODEL_TRIANGLE_BUDGET, SCENE_TRIANGLE_BUDGET, buildHeartModel, triangleCount } from './index';

export type PartGroup = 'Chambers' | 'Septa and papillary muscles' | 'Valves' | 'Great vessels and veins' | 'Pericardium and chest';

export function partGroup(p: Part): PartGroup {
  if (/^(lv|rv|la|ra)-/.test(p.id)) return 'Chambers';
  if (/septum|papillary/.test(p.id)) return 'Septa and papillary muscles';
  if (/valve|leaflet/.test(p.id)) return 'Valves';
  if (/^(aorta|pa|rpa|lpa|rvot|svc|ivc)-/.test(p.id)) return 'Great vessels and veins';
  return 'Pericardium and chest';
}

export function anatomyReport(parts: readonly Part[] = buildHeartModel()) {
  return {
    parts: parts.map((p) => ({ id: p.id, label: p.label, kind: p.kind, group: partGroup(p), triangles: p.mesh.indices.length / 3, vertices: p.mesh.positions.length / 3 })),
    part_count: parts.length,
    triangles: triangleCount(parts),
    model_budget: MODEL_TRIANGLE_BUDGET,
    scene_budget: SCENE_TRIANGLE_BUDGET,
    schema_problems: validateParts(parts).length,
  };
}
