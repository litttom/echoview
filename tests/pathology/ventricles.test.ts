import { describe, expect, it } from 'vitest';
import { END_SYSTOLE, heartState, withConditions, type Conditions } from '../../src/core';
import {
  CRITERIA, FINDINGS, NAMED_CONDITIONS, chamberArea, lvDiameter, measureVentricles, namedCondition, ringTravel, septumFlattening, ventricleFindings, wallThickness,
  type VentricleSigns,
} from '../../src/pathology';
import { MOTION_BUDGET } from '../../src/slice/budget';
import { pickRegion } from '../../src/slice/geometry';
import { cut, still } from './helpers';

/** Low preload and the ventricles (plan step P3), measured on the slices of the views that show them. Criteria: docs/fusic-reference.md, sections 2 and 4. */

const C = CRITERIA;
const measured = new Map<Conditions, VentricleSigns>();
/** The signs over the whole beat as the app plays it. */
const signs = (conditions: Conditions): VentricleSigns => {
  let m = measured.get(conditions);
  if (!m) measured.set(conditions, (m = measureVentricles((view, cardiac, breathing) => cut(view, heartState({ cardiac, breathing, conditions })), MOTION_BUDGET.phases)));
  return m;
};
const of = (id: string): VentricleSigns => signs(namedCondition(id).conditions);
const CASES = {
  'lv-dilated': ['lv-dilated'],
  'lv-impaired': ['lv-impaired'],
  'rv-dilated': ['rv-dilated', 'rv-dilated-volume', 'rv-dilated-pressure'],
  'rv-impaired': ['rv-impaired'],
  'low-preload': ['low-preload'],
} as const;
const IDS = Object.values(CASES).flat();
const at = (id: string, view: Parameters<typeof cut>[0], cardiac: number) => cut(view, heartState({ cardiac, conditions: namedCondition(id).conditions }));

describe('the criteria', () => {
  it('sit clear of FUSIC’s thresholds on both sides', () => {
    // LVIDd 60 mm, MAPSE 12 mm, RV:LV 0.6 and 2/3, TAPSE 17 mm
    expect(C.lvDilated.yes).toBeGreaterThanOrEqual(65);
    expect(C.lvDilated.no).toBeLessThanOrEqual(50);
    expect(C.lvEjection).toMatchObject({ yes: 0.35, no: 0.55 });
    expect(C.mapse).toMatchObject({ yes: 8, no: 12 });
    expect(C.rvToLv.yes).toBeGreaterThanOrEqual(0.8);
    expect(C.rvToLv.no).toBeLessThanOrEqual(0.55);
    expect(C.tapse).toMatchObject({ yes: 12, no: 17 });
    expect(C.ivcSmall.yes).toBeLessThanOrEqual(10);
    expect(C.ivcCollapse.yes).toBeGreaterThanOrEqual(0.5);
  });
});

describe('each condition, over the whole beat', () => {
  for (const [finding, ids] of Object.entries(CASES)) {
    for (const id of ids) {
      it(`${id} meets the criterion of ${finding} and of nothing else`, () => {
        expect(namedCondition(id).findings).toEqual([finding]);
        expect(ventricleFindings(of(id))).toEqual([finding]);
      });
    }
  }

  it('the normal heart meets none, and neither does a heart with fluid', () => {
    for (const c of NAMED_CONDITIONS.filter((x) => !(IDS as readonly string[]).includes(x.id))) expect(ventricleFindings(signs(c.conditions)), c.id).toEqual([]);
  });

  it('every finding on the form has a condition, and normal hearts have none', () => {
    for (const f of FINDINGS) expect(NAMED_CONDITIONS.some((c) => c.findings.includes(f)), f).toBe(true);
  });

  it('whoever does not have a finding is well clear of it, not just short of it', () => {
    expect(NAMED_CONDITIONS.length).toBeGreaterThan(8);
    for (const { id, conditions, findings } of NAMED_CONDITIONS) {
      const m = signs(conditions);
      const without = (f: (typeof FINDINGS)[number]): boolean => !findings.includes(f);
      if (without('lv-dilated')) expect(m.lvDiameter, id).toBeLessThan(C.lvDilated.no);
      if (without('lv-impaired')) {
        expect(m.ejectionFraction, id).toBeGreaterThan(C.lvEjection.no);
        expect(m.mapse, id).toBeGreaterThan(C.mapse.no);
      }
      if (without('rv-dilated')) expect(m.rvToLv, id).toBeLessThan(C.rvToLv.no);
      if (without('rv-impaired')) expect(m.tapse, id).toBeGreaterThan(C.tapse.no);
      if (without('low-preload')) {
        expect(m.ivcDiameter, id).toBeGreaterThan(C.ivcSmall.no);
        expect(m.ivcCollapse, id).toBeLessThan(C.ivcCollapse.no);
        expect(m.papillaryGap, id).toBeGreaterThan(C.papillaryGap.no);
      }
      if (without('rv-dilated')) for (const f of [m.septumDiastole, m.septumSystole]) expect(f, id).toBeLessThan(C.septumFlat.no);
    }
  });
});

describe('LV dilated', () => {
  it('looks wide in every view listed, at the end of filling, and still contracts', () => {
    expect(namedCondition('lv-dilated').shownIn.map((s) => s.view)).toEqual(['plax', 'a4c', 'psax-pm']);
    for (const view of ['plax', 'a4c'] as const) expect(lvDiameter(at('lv-dilated', view, 0)).mm, view).toBeGreaterThanOrEqual(C.lvDilated.yes);
    // the same diameter from the area of the round short-axis section
    expect(2 * Math.sqrt(chamberArea(at('lv-dilated', 'psax-pm', 0), 'lv-cavity') / Math.PI)).toBeGreaterThan(1.35 * 2 * Math.sqrt(chamberArea(at('normal', 'psax-pm', 0), 'lv-cavity') / Math.PI));
    expect(of('lv-dilated').ejectionFraction).toBeGreaterThan(C.lvEjection.no);
  });

  it('keeps a wall of believable thickness, and so does every other condition', () => {
    for (const c of NAMED_CONDITIONS) {
      const mm = wallThickness(cut('psax-pm', still(c.conditions)));
      expect(mm, c.id).toBeGreaterThanOrEqual(5);
      expect(mm, c.id).toBeLessThanOrEqual(11);
    }
  });
});

describe('LV impaired', () => {
  it('thickens and narrows visibly less in every view listed', () => {
    const [sick, well] = [of('lv-impaired'), of('normal')];
    expect(sick.wallThickening - 1).toBeLessThan((well.wallThickening - 1) / 2);
    expect(sick.lvShortening).toBeLessThan(well.lvShortening / 2);
    expect(sick.lvDiameter).toBeCloseTo(well.lvDiameter, 1);
  });

  it('is global: all sides of the wall come in by the same share', () => {
    const { conditions } = namedCondition('lv-impaired');
    const reach = (cardiac: number, k: number): number => {
      const slice = cut('psax-pm', heartState({ cardiac, conditions }));
      const c = slice.regions.find((r) => r.partId === 'lv-cavity')!.polygons[0]!.outer;
      const mid = { lateral: c.reduce((a, p) => a + p.lateral, 0) / c.length, depth: c.reduce((a, p) => a + p.depth, 0) / c.length };
      const a = (k * Math.PI) / 4;
      let r = 0;
      while (r < 60 && /lv-cavity|papillary/.test(pickRegion(slice, { lateral: mid.lateral + r * Math.cos(a), depth: mid.depth + r * Math.sin(a) })?.partId ?? '')) r += 0.25;
      return r;
    };
    const share = Array.from({ length: 8 }, (_, k) => 1 - reach(END_SYSTOLE, k) / reach(0, k));
    expect(Math.min(...share)).toBeGreaterThan(0.02);
    expect(Math.max(...share) - Math.min(...share)).toBeLessThan(0.12);
  });
});

describe('RV dilated', () => {
  it('has a round septum in one case, one flat in diastole only and one flat throughout', () => {
    const flat = C.septumFlat;
    const m = CASES['rv-dilated'].map(of) as [VentricleSigns, VentricleSigns, VentricleSigns];
    expect(m[0].septumDiastole).toBeLessThan(flat.no);
    expect(m[0].septumSystole).toBeLessThan(flat.no);
    expect(m[1].septumDiastole).toBeGreaterThanOrEqual(flat.yes);
    expect(m[1].septumSystole).toBeLessThan(flat.no);
    expect(m[2].septumDiastole).toBeGreaterThanOrEqual(flat.yes);
    expect(m[2].septumSystole).toBeGreaterThanOrEqual(flat.yes);
  });

  it('is never known by the septum alone: the short-axis view is listed only where the septum is flat, and the RV is large in A4C each time', () => {
    for (const id of CASES['rv-dilated']) {
      const views = namedCondition(id).shownIn.map((s) => s.view);
      expect(views).toContain('a4c');
      expect(views.includes('psax-pm'), id).toBe(id !== 'rv-dilated');
    }
    const onlyFlat = signs(withConditions({ septum: { diastole: 1, systole: 1 } }));
    expect(onlyFlat.septumDiastole).toBeGreaterThanOrEqual(C.septumFlat.yes);
    expect(ventricleFindings(onlyFlat)).toEqual([]);
  });

  it('flattens by degrees, and keeps the thickness of the septum', () => {
    const flat = (k: number) => cut('psax-pm', still(withConditions({ septum: { diastole: k } })));
    expect(septumFlattening(flat(0.5))).toBeGreaterThan(septumFlattening(flat(0)) + 0.05);
    expect(septumFlattening(flat(1))).toBeGreaterThan(septumFlattening(flat(0.5)) + 0.05);
    const across = (k: number): number => {
      const slice = flat(k);
      const [lv, rv] = (['lv-cavity', 'rv-cavity'] as const).map((id) => slice.regions.find((r) => r.partId === id)!.anchor);
      let mm = 0;
      for (let i = 0; i < 1000; i++) if (pickRegion(slice, { lateral: lv!.lateral + ((rv!.lateral - lv!.lateral) * i) / 1000, depth: lv!.depth + ((rv!.depth - lv!.depth) * i) / 1000 })?.partId === 'iv-septum') mm += Math.hypot(rv!.lateral - lv!.lateral, rv!.depth - lv!.depth) / 1000;
      return mm;
    };
    expect(across(0)).toBeGreaterThan(6);
    expect(Math.abs(across(1) - across(0))).toBeLessThan(2);
  });
});

describe('RV impaired', () => {
  it('moves its free wall less, in both views listed', () => {
    const [sick, well] = [of('rv-impaired'), of('normal')];
    expect(sick.rvAreaChange).toBeLessThan(0.25);
    expect(well.rvAreaChange).toBeGreaterThan(0.35);
    const subcostal = (id: string): number => ringTravel(at(id, 'subcostal-4c', 0), at(id, 'subcostal-4c', END_SYSTOLE), 'rv').mm;
    expect(subcostal('rv-impaired')).toBeLessThanOrEqual(C.tapse.yes);
    expect(subcostal('normal')).toBeGreaterThan(C.tapse.no);
  });
});

describe('low preload', () => {
  it('needs the small vigorous LV as well as the IVC: neither alone is the finding', () => {
    const { lv, rv, ivc } = namedCondition('low-preload').conditions;
    expect(ventricleFindings(signs(withConditions({ ivc })))).toEqual([]);
    expect(ventricleFindings(signs(withConditions({ lv, rv })))).toEqual([]);
  });

  it('is not given away by collapse alone: a normal IVC collapses visibly too', () => {
    for (const c of NAMED_CONDITIONS) expect(signs(c.conditions).ivcCollapse, c.id).toBeGreaterThanOrEqual(0.25);
  });

  it('has a small LV that empties more than a normal one, and a small RV', () => {
    const [low, well] = [of('low-preload'), of('normal')];
    expect(low.lvDiameter).toBeLessThan(0.87 * well.lvDiameter);
    expect(low.lvShortening).toBeGreaterThan(well.lvShortening + 0.05);
    expect(chamberArea(at('low-preload', 'a4c', 0), 'rv-cavity')).toBeLessThan(0.9 * chamberArea(at('normal', 'a4c', 0), 'rv-cavity'));
  });
});
