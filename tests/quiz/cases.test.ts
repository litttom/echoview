import { describe, expect, it } from 'vitest';
import { buildHeartModel, createHeartModel } from '../../src/anatomy';
import { heartState, planeFromPose, rockPose, rotatePose, tiltPose, withConditions } from '../../src/core';
import { CRITERIA, FINDINGS, NAMED_CONDITIONS, ivcDiameter, namedCondition, rvToLv, type Finding, type NamedCondition } from '../../src/pathology';
import { ANSWERS, CASE_SECTOR, CASE_VIEWS, FINDING_INFO, LANDING, NORMAL_SHARE, adviseCaseView, checkCaseView, drawCase, landings, markCase, seededRandom, type CaseAnswer, type CaseViewId } from '../../src/quiz';
import { sliceParts, type Slice } from '../../src/slice/geometry';
import { VIEW_IDS, viewPresets } from '../../src/views';
import { ProbeControlModel, createSkin } from '../../src/controls';
import type { EchoWindow } from '../../src/views';

/** The case quiz's rules (plan step P4), for every condition there is: a new one is covered without a change here. */

const rest = buildHeartModel();
const model = createHeartModel(rest);
const presets = viewPresets(rest);
const pose = (view: string) => presets.find((p) => p.id === view)!.pose;
const partsOf = (c: NamedCondition) => model.parts(heartState({ conditions: c.conditions }));
const normal = namedCondition('normal');
const ill = NAMED_CONDITIONS.filter((c) => c.findings.length > 0);

const seen = new Map<string, Slice>();
function standard(c: NamedCondition, view: CaseViewId): Slice {
  const key = `${c.id}:${view}`;
  let s = seen.get(key);
  if (!s) seen.set(key, (s = sliceParts(partsOf(c), planeFromPose(pose(view)))));
  return s;
}
const foundIn = (c: NamedCondition, views: readonly CaseViewId[]) => new Map(views.map((v) => [v, standard(c, v)]));
const truth = (c: NamedCondition) => Object.fromEntries(FINDINGS.map((f) => [f, c.findings.includes(f) ? 'yes' : 'no'])) as Record<Finding, CaseAnswer>;
const same = (a: CaseAnswer) => Object.fromEntries(FINDINGS.map((f) => [f, a])) as Record<Finding, CaseAnswer>;
const markOf = (c: NamedCondition, views: readonly CaseViewId[], f: Finding, a: CaseAnswer) =>
  markCase(c, foundIn(c, views), { ...truth(c), [f]: a }).findings.find((x) => x.finding === f)!;

describe('a view counts as found when its slice shows what it must', () => {
  for (const c of NAMED_CONDITIONS) {
    it(`${c.id}: every view asked for can be found`, () => {
      for (const v of CASE_VIEWS) expect(checkCaseView(v, standard(c, v)), v).toEqual({ found: true, missing: [] });
    });
  }

  it('no other standard view passes for one that is asked for', () => {
    for (const other of VIEW_IDS) {
      const slice = sliceParts(rest, planeFromPose(pose(other)));
      expect(CASE_VIEWS.filter((v) => checkCaseView(v, slice).found), other).toEqual((CASE_VIEWS as readonly string[]).includes(other) ? [other] : []);
    }
  });

  it('a subcostal image is no apical one in any heart, however large a chamber is', () => {
    for (const c of NAMED_CONDITIONS) expect(checkCaseView('a4c', standard(c, 'subcostal-4c')), c.id).toEqual({ found: false, missing: ['apex at the top'] });
  });

  it('a pose off the preset still counts while the slice shows it all', () => {
    expect(checkCaseView('a4c', sliceParts(rest, planeFromPose(rotatePose(pose('a4c'), 12)))).found).toBe(true);
  });

  it('is judged on the slice, not on the pose: at the very preset, a heart without a mitral valve is not enough', () => {
    const slice = sliceParts(rest.filter((p) => !p.id.startsWith('mitral')), planeFromPose(pose('plax')));
    expect(checkCaseView('plax', slice)).toEqual({ found: false, missing: ['both mitral leaflets'] });
  });

  it('what lies outside the image does not count', () => {
    expect(checkCaseView('plax', standard(normal, 'plax'), { ...CASE_SECTOR, depthMm: 110 }).missing).toContain('descending aorta');
  });

  it('names what is missing without a word about fluid or any finding', () => {
    for (const c of NAMED_CONDITIONS) {
      for (const v of CASE_VIEWS) for (const w of CASE_VIEWS) for (const m of checkCaseView(v, standard(c, w)).missing) expect(m).not.toMatch(/fluid|effusion|dilat|impair|preload|normal/i);
    }
  }, 60_000);

  it('says the same is missing in every heart at the same pose, so the hint does not tell them apart', () => {
    for (const v of CASE_VIEWS) {
      for (const w of CASE_VIEWS) {
        const hint = checkCaseView(v, standard(normal, w)).missing;
        for (const c of ill) expect(checkCaseView(v, standard(c, w)).missing, `${v} at ${w}, ${c.id}`).toEqual(hint);
      }
    }
  }, 60_000);

  it('where the probe lands, and wherever a view is not found, the hint is the same for every heart', () => {
    const controls = new ProbeControlModel(presets, 'plax', createSkin(rest.find((p) => p.id === 'chest')!.mesh));
    const poses = (['parasternal', 'apical', 'subcostal'] as const).flatMap((w) =>
      [-50, 50].flatMap((turn) => [-12, 12].map((lean) => {
        controls.setWindow(w);
        controls.setRotation(controls.state().rotationDeg + turn);
        controls.setTilt(controls.state().tiltDeg + lean);
        return controls.pose();
      })));
    let differed = 0;
    for (const p of poses) {
      const usual = sliceParts(rest, planeFromPose(p));
      // one heart of each kind that changes the shapes: the largest and the smallest chambers, and fluid
      for (const c of ['lv-dilated', 'rv-dilated', 'low-preload', 'pericardial-effusion-large'].map(namedCondition)) {
        const own = sliceParts(partsOf(c), planeFromPose(p));
        for (const v of CASE_VIEWS) {
          const [mine, normals, told] = [checkCaseView(v, own), checkCaseView(v, usual), adviseCaseView(v, own, usual)];
          if (v !== 'a4c' && v !== 'subcostal-ivc') expect(told.found).toBe(mine.found);
          if (!mine.found) expect(told.found).toBe(false);
          if (!told.found && !normals.found) expect(told.missing, `${v}, ${c.id}`).toEqual(normals.missing);
          if (!mine.found) expect(told.missing.length).toBeGreaterThan(0);
          if (mine.missing.join() !== normals.missing.join()) differed++;
        }
      }
    }
    // the hearts do differ at these poses, so the test has something to catch
    expect(differed).toBeGreaterThan(10);
  }, 90_000);

  it('every view can be found with the panel alone: a window button, the sliders and the angle buttons', () => {
    const controls = new ProbeControlModel(presets, 'plax', createSkin(rest.find((p) => p.id === 'chest')!.mesh));
    const way: Record<CaseViewId, [EchoWindow, number, number, number]> = {
      plax: ['parasternal', -42, 0, 0], 'psax-pm': ['parasternal', 56, 0, -30], a4c: ['apical', 61, 0, 0], 'subcostal-4c': ['subcostal', 106, 0, 0], 'subcostal-ivc': ['subcostal', 38, 12, 0],
    };
    for (const v of CASE_VIEWS) {
      const [w, rotation, tilt, rock] = way[v];
      controls.setWindow(w);
      controls.setRotation(rotation);
      controls.setTilt(tilt);
      controls.setRock(rock);
      expect(checkCaseView(v, sliceParts(rest, planeFromPose(controls.pose()))).missing, v).toEqual([]);
    }
  });
});

describe('marking', () => {
  for (const c of NAMED_CONDITIONS) {
    it(`${c.id}: with all five views, the true answers are all right and nothing is unable to be assessed`, () => {
      const r = markCase(c, foundIn(c, CASE_VIEWS), truth(c));
      expect(r.findings.map((f) => f.mark)).toEqual(FINDINGS.map(() => 'right'));
      expect(r).toMatchObject({ right: FINDINGS.length, answerable: FINDINGS.length });
      for (const f of markCase(c, foundIn(c, CASE_VIEWS), same('unable')).findings) expect(f.mark, f.finding).toBe('wrong');
    });

    it(`${c.id}: without a view, "unable to assess" is fair and nothing scores`, () => {
      for (const a of ANSWERS) {
        const r = markCase(c, new Map(), same(a));
        expect(new Set(r.findings.map((f) => f.mark))).toEqual(new Set([a === 'unable' ? 'fair' : 'unsupported']));
        expect(r).toMatchObject({ right: 0, answerable: 0 });
      }
    });

    it(`${c.id}: each finding it has is explained on a view that shows it, found or not`, () => {
      for (const views of [CASE_VIEWS, []]) {
        for (const f of markCase(c, foundIn(c, views), truth(c)).findings.filter((x) => x.truth === 'yes')) {
          expect(c.shownIn.map((s) => s.view)).toContain(f.view);
          expect(f.own).toBe(views.length > 0);
          const { locate } = FINDING_INFO[f.finding];
          if (locate) expect(locate(standard(c, f.view), f.view), f.finding).not.toBeNull();
        }
      }
    });
  }

  it('right-sided pleural fluid cannot be told from PLAX: "unable" is fair, "no" scores nothing, and with the subcostal view it counts', () => {
    const c = namedCondition('pleural-effusion-right');
    expect(markOf(c, ['plax'], 'pleural-fluid', 'unable').mark).toBe('fair');
    expect(markOf(c, ['plax'], 'pleural-fluid', 'no').mark).toBe('unsupported');
    expect(markOf(c, ['plax', 'subcostal-4c'], 'pleural-fluid', 'yes')).toMatchObject({ mark: 'right', view: 'subcostal-4c', own: true });
    expect(markOf(c, ['plax', 'subcostal-4c'], 'pleural-fluid', 'no').mark).toBe('wrong');
  });

  it('fluid in plain sight counts where it cannot be measured, and a corner of it is enough for yes', () => {
    const off = (id: string, view: CaseViewId, rotate: number, tilt: number, rock: number) => {
      const c = namedCondition(id);
      const slice = sliceParts(partsOf(c), planeFromPose(rockPose(tiltPose(rotatePose(pose(view), rotate), tilt), rock)));
      expect(checkCaseView(view, slice).found, `${id} ${view}`).toBe(true);
      const f = c.findings[0]!;
      expect(FINDING_INFO[f].locate!(slice, view), `${id} ${view}`).toBeNull();
      return (a: CaseAnswer) => markCase(c, new Map([[view, slice]]), { ...truth(c), [f]: a }).findings.find((x) => x.finding === f)!;
    };
    for (const mark of [
      off('pleural-effusion-right', 'plax', -24, -3, 0),
      off('pleural-effusion-right', 'subcostal-ivc', 8, -3, 0),
      off('pleural-effusion-right', 'subcostal-4c', 16, 3, 0),
    ]) {
      expect(mark('yes')).toMatchObject({ mark: 'right', own: true });
      expect(mark('no').mark).toBe('wrong');
      expect(mark('unable').mark).toBe('wrong');
    }
    const corner = off('pleural-effusion-right', 'plax', 0, 0, 0);
    expect(corner('yes')).toMatchObject({ mark: 'right', view: 'plax', own: true });
    expect(corner('no')).toMatchObject({ mark: 'unsupported', view: 'subcostal-4c', own: false });
    expect(corner('unable').mark).toBe('fair');
    // out of sight: nothing to go by
    expect(off('pleural-effusion-right', 'psax-pm', 0, 0, 0)('yes').mark).toBe('unsupported');
  });

  it('no pleural fluid takes both sides of the chest, low preload the IVC and the left ventricle', () => {
    expect(markOf(normal, ['plax'], 'pleural-fluid', 'no').mark).toBe('unsupported');
    expect(markOf(normal, ['plax', 'subcostal-4c'], 'pleural-fluid', 'no').mark).toBe('right');
    expect(markOf(normal, ['subcostal-ivc'], 'low-preload', 'no').mark).toBe('unsupported');
    expect(markOf(normal, ['subcostal-ivc', 'psax-pm'], 'low-preload', 'no').mark).toBe('right');
  });

  it('the size of the RV is judged in A4C only: the subcostal view makes a normal one look large', () => {
    for (const c of [normal, namedCondition('rv-dilated')]) {
      const right = c === normal ? 'no' : 'yes';
      expect(markOf(c, ['subcostal-4c'], 'rv-dilated', 'unable').mark).toBe('fair');
      for (const a of ['yes', 'no'] as const) expect(markOf(c, ['subcostal-4c'], 'rv-dilated', a)).toMatchObject({ mark: 'unsupported', view: 'a4c', own: false });
      expect(markOf(c, ['a4c'], 'rv-dilated', right)).toMatchObject({ mark: 'right', view: 'a4c', own: true });
    }
  });

  it('wherever an image counts as A4C, the size of the RV can be read off it, in every heart that changes a ventricle', () => {
    let accepted = 0;
    let refused = 0;
    for (const turn of [-32, -24, -16, -8, 0, 8, 16, 24, 32, 38]) {
      for (const lean of [-5, 0, 5]) {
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

  it('wherever an image counts as the IVC view, the vein joins the right atrium and reads true where it is measured', () => {
    let accepted = 0;
    let apart = 0;
    // every degree of tilt up to where no image is accepted: the vein leaves the plane within a few
    for (const turn of [-24, -12, -2, 0, 2, 12, 24]) for (const lean of [-8, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 8]) {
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
        else expect(mm, `low preload at ${turn}/${lean}`).toBeLessThanOrEqual(CRITERIA.ivcSmall.yes);
      }
    }
    expect(accepted).toBeGreaterThan(20);
    expect(apart).toBeGreaterThan(10);
  }, 90_000);

  it('an image that misleads about a size is not held against her', () => {
    const at = (id: string, turn: number) => sliceParts(partsOf(namedCondition(id)), planeFromPose(rotatePose(pose('a4c'), turn)));
    for (const [id, turn, says] of [['normal', 35, 'yes'], ['rv-dilated', -30, 'no']] as const) {
      const c = namedCondition(id);
      const slice = at(id, turn);
      expect(FINDING_INFO['rv-dilated'].reads!(slice), id).toBe(says);
      const of = (a: CaseAnswer) => markCase(c, new Map([['a4c', slice]]), { ...truth(c), 'rv-dilated': a }).findings.find((f) => f.finding === 'rv-dilated')!;
      expect(of('unable').mark).toBe('fair');
      // neither held against her nor explained on it
      expect(of(says)).toMatchObject({ mark: 'unsupported', view: 'a4c', own: false });
    }
  });

  it('the standard views read true for the size of both ventricles, in every heart', () => {
    for (const c of NAMED_CONDITIONS) {
      for (const f of ['lv-dilated', 'rv-dilated'] as const) for (const v of FINDING_INFO[f].needs.flat()) expect(FINDING_INFO[f].reads!(standard(c, v)), `${c.id}, ${f}, ${v}`).toBe(truth(c)[f]);
    }
  });

  it('a new condition needs only data: several findings at once are marked and explained', () => {
    const c: NamedCondition = {
      id: 'made-up', name: 'Made up',
      conditions: withConditions({ pericardialFluid: { posteriorMm: 15, anteriorMm: 12 }, pleuralFluid: { rightMm: 25 }, lv: { inward: 0.32, lengthwise: 0.48 } }),
      findings: ['lv-impaired', 'pericardial-fluid', 'pleural-fluid'],
      shownIn: [{ view: 'plax', depthMm: 200 }],
    };
    const r = markCase(c, foundIn(c, CASE_VIEWS), truth(c));
    expect(r.right).toBe(FINDINGS.length);
    expect(r.findings.filter((f) => f.truth === 'yes').map((f) => f.view)).toEqual(['plax', 'plax', 'a4c']);
  });

  it('every question names views a case asks for', () => {
    for (const f of FINDINGS) {
      const { needs, parts } = FINDING_INFO[f];
      expect(needs.length).toBeGreaterThan(0);
      for (const v of needs.flat()) expect(CASE_VIEWS).toContain(v);
      expect(parts.length).toBeGreaterThan(0);
    }
  });
});

describe('where the probe lands', () => {
  it('says nothing about the heart: every condition has the same share of every landing, for the seeds a case takes', () => {
    const rand = seededRandom(20261231);
    const n = 40_000;
    const count = new Map<string, number>();
    const add = (k: string) => count.set(k, (count.get(k) ?? 0) + 1);
    const marks = new Set<string>();
    for (let i = 0; i < n; i++) {
      const seed = Math.floor(rand() * 2 ** 31);
      const heart = drawCase(seed).id;
      const land = landings(seed);
      const first = land();
      const second = land();
      add(heart);
      for (const m of [`turn ${first.rotationDeg}`, `lean ${first.tiltDeg}`, `turns ${Math.sign(first.rotationDeg)}`, `next ${Math.sign(second.rotationDeg)} ${Math.sign(second.tiltDeg)}`]) {
        marks.add(m);
        add(m);
        add(`${heart}|${m}`);
      }
    }
    for (const { id } of NAMED_CONDITIONS) {
      for (const m of marks) {
        const expected = (count.get(id)! * count.get(m)!) / n;
        // chance alone stays within five standard deviations
        expect(Math.abs((count.get(`${id}|${m}`) ?? 0) - expected), `${id}, ${m}`).toBeLessThan(5 * Math.sqrt(expected));
      }
    }
  });

  it('no view is found before the probe is moved', () => {
    const controls = new ProbeControlModel(presets, 'plax', createSkin(rest.find((p) => p.id === 'chest')!.mesh));
    // at every window, for every view: the button of another window may be the one she taps
    for (const w of ['parasternal', 'apical', 'subcostal', 'suprasternal'] as const) {
      for (const turn of [-1, 1]) for (const lean of [-1, 1]) for (const r of [LANDING.rotation[0], 48, LANDING.rotation[1]]) for (const t of LANDING.tilt) {
        controls.setWindow(w);
        controls.setRotation(controls.state().rotationDeg + turn * r);
        controls.setTilt(controls.state().tiltDeg + lean * t);
        for (const c of [normal, namedCondition('lv-dilated')]) {
          const slice = sliceParts(partsOf(c), planeFromPose(controls.pose()));
          for (const v of CASE_VIEWS) expect(checkCaseView(v, slice).found, `${c.id}, ${v} at ${w} ${turn * r}/${lean * t}`).toBe(false);
        }
      }
    }
  }, 90_000);
});

describe('drawing a case', () => {
  it('is normal about as often as set, and every condition comes up', () => {
    const drawn = Array.from({ length: 2000 }, (_, i) => drawCase(i + 1).id);
    const share = drawn.filter((id) => id === 'normal').length / drawn.length;
    expect(Math.abs(share - NORMAL_SHARE)).toBeLessThan(0.05);
    expect(new Set(drawn)).toEqual(new Set(NAMED_CONDITIONS.map((c) => c.id)));
  });
  it('takes the conditions as given', () => {
    expect(drawCase(1, ill.slice(0, 1))).toBe(ill[0]);
    expect(drawCase(1, [normal])).toBe(normal);
  });
});
