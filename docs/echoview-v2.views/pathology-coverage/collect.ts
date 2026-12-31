// Measures each named condition on the slices of the views that show it, over all 24 phases of a beat:
//   npx vite-node docs/echoview-v2.views/pathology-coverage/collect.ts > docs/echoview-v2.views/pathology-coverage/data.json
import { heartState, loopStates, planeFromPose } from '../../../src/core';
import { buildHeartModel, createHeartModel } from '../../../src/anatomy';
import { CRITERIA, NAMED_CONDITIONS, PERICARDIAL_CASE_MM, PLEURAL_CASE_MM, atDescendingAorta, measureVentricles, pericardialDepth, pleuralBesideHeart, type Finding, type Span, type VentricleSigns } from '../../../src/pathology';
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
const isFluid = (c: (typeof NAMED_CONDITIONS)[number]): boolean => c.id === 'normal' || c.findings.some((f) => f.endsWith('-fluid'));
for (const c of NAMED_CONDITIONS.filter(isFluid)) {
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

// the ventricles and the IVC: each sign in every heart, with the criterion a case must reach
const hearts = NAMED_CONDITIONS.filter((c) => c.id === 'normal' || !isFluid(c)).map((c) => ({
  c,
  m: measureVentricles((view, cardiac, breathing) => sliceParts(model.parts(heartState({ cardiac, breathing, conditions: c.conditions })), planeFromPose(viewPreset(view, rest).pose)), MOTION_BUDGET.phases),
}));
const sign = (name: string, view: string, unit: 'mm' | '%' | '', key: keyof VentricleSigns, finding: Finding, criterion: number, above: boolean) => ({
  name, view, unit, criterion: unit === '%' ? 100 * criterion : criterion, above,
  rows: hearts.map(({ c, m }) => ({ condition: c.name, value: Math.round((unit === '%' ? 100 : 1) * m[key] * 100) / 100, has: c.findings.includes(finding) })),
});
const ventricles = [
  sign('LV diameter at end-diastole', 'PLAX', 'mm', 'lvDiameter', 'lv-dilated', CRITERIA.lvDilated.yes, true),
  sign('LV ejection fraction', 'A4C', '%', 'ejectionFraction', 'lv-impaired', CRITERIA.lvEjection.yes, false),
  sign('MAPSE', 'A4C', 'mm', 'mapse', 'lv-impaired', CRITERIA.mapse.yes, false),
  sign('RV area over LV area', 'A4C', '', 'rvToLv', 'rv-dilated', CRITERIA.rvToLv.yes, true),
  sign('TAPSE', 'A4C', 'mm', 'tapse', 'rv-impaired', CRITERIA.tapse.yes, false),
  sign('IVC diameter at end-expiration', 'SC IVC', 'mm', 'ivcDiameter', 'low-preload', CRITERIA.ivcSmall.yes, false),
  sign('Gap between the papillary muscles at end-systole', 'PSAX', 'mm', 'papillaryGap', 'low-preload', CRITERIA.papillaryGap.yes, false),
];
console.log(JSON.stringify({ phases: MOTION_BUDGET.phases, rows, aorta, ventricles }, null, 1));
