import { afterEach, describe, expect, it } from 'vitest';
import { buildHeartModel, createHeartModel } from '../../src/anatomy';
import { ProbeControlModel, createSkin } from '../../src/controls';
import { END_SYSTOLE, heartState, planeFromPose, rotatePose, tiltPose } from '../../src/core';
import { CRITERIA, FINDINGS, chamberArea, ivcDiameter, lvDiameter, namedCondition, rvToLv, type Finding, type NamedCondition } from '../../src/pathology';
import { adviseCaseView, checkCaseView, markCase, type CaseAnswer, type CaseViewId } from '../../src/quiz';
import { sliceParts, type Slice } from '../../src/slice/geometry';
import { viewPresets, type EchoWindow } from '../../src/views';

/**
 * An image that counts as a view must show each sign as it is, in every heart
 * (plan step P4). A small version of the sweep the limits were taken from:
 * around each view, over the edge of what is accepted.
 */

/** Lets the test worker report: a long run of work without a pause makes it look dead. */
const pause = () => new Promise((r) => setTimeout(r));
afterEach(pause);

const rest = buildHeartModel();
const model = createHeartModel(rest);
const presets = viewPresets(rest);
const pose = (view: string) => presets.find((p) => p.id === view)!.pose;
const normal = namedCondition('normal');
const truth = (c: NamedCondition) => Object.fromEntries(FINDINGS.map((f) => [f, c.findings.includes(f) ? 'yes' : 'no'])) as Record<Finding, CaseAnswer>;
const partsOf = (c: NamedCondition, cardiac = 0) => model.parts(heartState({ conditions: c.conditions, cardiac }));

/** Share of a chamber's area lost from end-diastole to end-systole. */
const squeeze = (id: string) => (d: Slice, s: Slice) => 1 - chamberArea(s, id) / chamberArea(d, id);
interface Sign {
  readonly name: string;
  readonly finding: Finding;
  measure(diastole: Slice, systole: Slice): number;
  /** The sign is there above this, or below it. */
  readonly above?: number;
  readonly below?: number;
}
const WIDE: Sign = { name: 'width of the LV', finding: 'lv-dilated', measure: (d) => lvDiameter(d).mm, above: 60 };
const LV: Sign = { name: 'squeeze of the LV', finding: 'lv-impaired', measure: squeeze('lv-cavity'), below: 0.31 };
const RV: Sign = { name: 'squeeze of the RV', finding: 'rv-impaired', measure: squeeze('rv-cavity'), below: 0.236 };
const SHARE: Sign = { name: 'RV over LV', finding: 'rv-dilated', measure: rvToLv, above: 2 / 3 };

/** Window, and the angles at which the panel finds the view. */
const VIEWS: Partial<Record<CaseViewId, { at: [EchoWindow, number, number, number]; signs: Sign[]; turns: number[]; leans: number[] }>> = {
  plax: { at: ['parasternal', -42, 0, 0], signs: [WIDE, LV], turns: [-24, -12, 0, 12, 24], leans: [-7, -4, 0, 4, 7] },
  'psax-pm': { at: ['parasternal', 56, 0, -30], signs: [LV], turns: [-24, 0, 24], leans: [-8, -4, 0, 4] },
  a4c: { at: ['apical', 61, 0, 0], signs: [WIDE, LV, SHARE, RV], turns: [-16, -8, 0, 8, 16], leans: [-5, -3, 0, 3, 5] },
  'subcostal-4c': { at: ['subcostal', 106, 0, 0], signs: [RV], turns: [-30, -20, -10, 0, 10, 20, 30], leans: [-4, -2, 0, 2, 4] },
};
const HEARTS: Record<Finding, string[]> = {
  'lv-dilated': ['lv-dilated', 'rv-dilated'], 'lv-impaired': ['lv-impaired', 'rv-dilated-volume'], 'rv-dilated': ['rv-dilated-volume', 'rv-dilated-pressure', 'low-preload'], 'rv-impaired': ['rv-impaired', 'lv-dilated'],
  'low-preload': [], 'pericardial-fluid': [], 'pleural-fluid': [],
};

describe('an image that counts shows each sign as it is', () => {
  for (const [v, { at: [window, rotation, tilt, rock], signs, turns, leans }] of Object.entries(VIEWS) as [CaseViewId, NonNullable<(typeof VIEWS)[CaseViewId]>][]) {
    for (const slide of [0, 10]) {
      it(`${v}${slide ? `, slid ${slide} mm` : ''}`, async () => {
        const controls = new ProbeControlModel(presets, 'plax', createSkin(rest.find((p) => p.id === 'chest')!.mesh));
        const ids = new Set(['normal', ...signs.flatMap((s) => HEARTS[s.finding])]);
        let counted = 0;
        let refused = 0;
        for (const turn of turns) {
          for (const lean of leans) {
            await pause();
            controls.setWindow(window);
            if (slide) {
              const [x, y, z] = controls.pose().position;
              controls.slideTo([x + slide * 0.7, y, z + slide * 0.7]);
            }
            controls.setRotation(rotation + turn);
            controls.setTilt(tilt + lean);
            controls.setRock(rock);
            const plane = planeFromPose(controls.pose());
            const usual = sliceParts(rest, plane);
            for (const id of ids) {
              const c = namedCondition(id);
              const own = sliceParts(partsOf(c), plane);
              if (!adviseCaseView(v, own, usual).found) {
                refused++;
                continue;
              }
              counted++;
              const systole = sliceParts(partsOf(c, END_SYSTOLE), plane);
              for (const s of signs) {
                const x = s.measure(own, systole);
                const there = s.above === undefined ? x < s.below! : x > s.above;
                expect(there, `${s.name} in ${id} at ${turn}/${lean}: ${x}`).toBe(c.findings.includes(s.finding));
              }
            }
          }
        }
        expect(counted).toBeGreaterThan(8);
        expect(refused).toBeGreaterThan(0);
      }, 90_000);
    }
  }

  it('wherever an image counts as A4C, the size of the RV can be read off it, in every heart that changes a ventricle', async () => {
    let accepted = 0;
    let refused = 0;
    for (const turn of [-32, -24, -16, -8, 0, 8, 16, 24, 32, 38]) {
      for (const lean of [-5, 0, 5]) {
        await pause();
        const plane = planeFromPose(tiltPose(rotatePose(pose('a4c'), turn), lean));
        const usual = sliceParts(rest, plane);
        for (const c of ['normal', 'low-preload', 'lv-dilated', 'rv-dilated', 'rv-dilated-volume', 'rv-dilated-pressure'].map(namedCondition)) {
          const own = sliceParts(partsOf(c), plane);
          if (!adviseCaseView('a4c', own, usual).found) {
            if (checkCaseView('a4c', own).found) refused++;
            continue;
          }
          accepted++;
          const says = rvToLv(own);
          const at = `${c.id} at ${turn}/${lean}: ${says}`;
          const mark = (a: CaseAnswer) => markCase(c, new Map([['a4c', own]]), { ...truth(c), 'rv-dilated': a }).findings.find((f) => f.finding === 'rv-dilated')!.mark;
          if (c.findings.includes('rv-dilated')) expect(says, at).toBeGreaterThan(2 / 3);
          else expect(says, at).toBeLessThanOrEqual(2 / 3);
          expect(mark(truth(c)['rv-dilated']), at).toBe('right');
        }
      }
    }
    expect(accepted).toBeGreaterThan(30);
    expect(refused).toBeGreaterThan(20);
  }, 90_000);

  it('wherever an image counts as the IVC view, the vein joins the right atrium and reads true where it is measured', async () => {
    let accepted = 0;
    let apart = 0;
    // every degree of tilt up to where no image is accepted: the vein leaves the plane within a few
    for (const turn of [-24, -12, -2, 0, 2, 12, 24]) for (const lean of [-8, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 8]) {
      await pause();
      const plane = planeFromPose(tiltPose(rotatePose(pose('subcostal-ivc'), turn), lean));
      const usual = sliceParts(rest, plane);
      for (const c of [normal, namedCondition('low-preload')]) {
        const own = sliceParts(partsOf(c), plane);
        const told = adviseCaseView('subcostal-ivc', own, usual);
        if (told.missing.some((m) => m === 'right atrium, where the vein joins it' || m === 'vena cava cut through its middle')) apart++;
        if (!told.found) continue;
        accepted++;
        const mm = ivcDiameter(own).mm;
        if (c === normal) expect(mm, `normal at ${turn}/${lean}`).toBeGreaterThanOrEqual(CRITERIA.ivcSmall.no);
        else expect(mm, `low preload at ${turn}/${lean}`).toBeLessThanOrEqual(12.5);
      }
    }
    expect(accepted).toBeGreaterThan(20);
    expect(apart).toBeGreaterThan(10);
  }, 90_000);
});
