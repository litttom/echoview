// Measures each named condition on the slices of the views that show it, over all 24 phases of a beat:
//   npx vite-node docs/echoview-v2.views/pathology-coverage/collect.ts > docs/echoview-v2.views/pathology-coverage/data.json
import { loopStates, planeFromPose } from '../../../src/core';
import { buildHeartModel, createHeartModel } from '../../../src/anatomy';
import { NAMED_CONDITIONS, PERICARDIAL_CASE_MM, PLEURAL_CASE_MM, atDescendingAorta, pericardialDepth, pleuralBesideHeart, type Span } from '../../../src/pathology';
import { MOTION_BUDGET } from '../../../src/slice';
import { sliceParts, type Slice } from '../../../src/slice/geometry';
import { viewPreset, type ViewId } from '../../../src/views';

const rest = buildHeartModel();
const model = createHeartModel(rest);
const round = (x: number): number => Math.round(x * 10) / 10;
const mm = (s: Span | null): number => round(s?.mm ?? 0);
const FLUID_VIEWS: readonly ViewId[] = ['plax', 'psax-pm', 'a4c', 'subcostal-4c'];

interface Sign {
  readonly finding: string;
  readonly what: string;
  readonly criterion: number;
  readonly measure: (s: Slice) => number;
}
const signs = (view: ViewId): Sign[] => {
  const pleural = (what: string, measure: Sign['measure']): Sign => ({ finding: 'pleural-fluid', what, criterion: PLEURAL_CASE_MM, measure });
  return [
    { finding: 'pericardial-fluid', what: 'pericardial fluid between heart and pericardium', criterion: PERICARDIAL_CASE_MM, measure: (s) => mm(pericardialDepth(s)) },
    ...(view === 'plax' ? [pleural('left pleural fluid behind the descending aorta', (s) => mm(atDescendingAorta(s, 'pleural-fluid-left').behind))] : []),
    ...(view === 'a4c' ? [pleural('left pleural fluid beside the left heart', (s) => mm(pleuralBesideHeart(s, 'left')))] : []),
    ...(view === 'subcostal-4c' ? [pleural('right pleural fluid beside the right heart', (s) => mm(pleuralBesideHeart(s, 'right')))] : []),
  ];
};

const rows = [];
const aorta = [];
for (const c of NAMED_CONDITIONS) {
  const states = loopStates(c.conditions, { phases: MOTION_BUDGET.phases, beatsPerBreath: 1 });
  for (const view of FLUID_VIEWS) {
    const preset = viewPreset(view, rest);
    const slices = states.map((s) => sliceParts(model.parts(s), planeFromPose(preset.pose)));
    for (const { finding, what, criterion, measure } of signs(view)) {
      const shows = c.shownIn.some((s) => s.view === view) && (c.findings as readonly string[]).includes(finding);
      const all = slices.map(measure);
      // the views that should show it, and the normal heart in the same views
      if (shows || c.id === 'normal') rows.push({ condition: c.name, id: c.id, view: preset.short, what, criterion, shows, endDiastole: all[0], lo: Math.min(...all), hi: Math.max(...all) });
    }
    if (view === 'plax') {
      const at = (fluid: string, where: 'inFront' | 'behind'): number => mm(atDescendingAorta(slices[0]!, fluid)[where]);
      aorta.push({ condition: c.name, inFront: Math.max(at('pericardial-fluid', 'inFront'), at('pleural-fluid-left', 'inFront')), behind: Math.max(at('pericardial-fluid', 'behind'), at('pleural-fluid-left', 'behind')) });
    }
  }
}
console.log(JSON.stringify({ phases: MOTION_BUDGET.phases, rows, aorta }, null, 1));
