import { describe, expect, it } from 'vitest';
import { NORMAL_CONDITIONS } from '../../src/core';
import { PERICARDIAL_CASE_MM, PLEURAL_CASE_MM, atDescendingAorta, descendingAorta, namedCondition, pericardialDepth, pleuralBesideHeart, type Span } from '../../src/pathology';
import { VIEW_IDS, type ViewId } from '../../src/views';
import { FLUIDS, cut, phasesOf } from './helpers';

/** Each criterion of docs/fusic-reference.md measured on the slices, at end-diastole and through the loop (plan step P2). */

const PERICARDIAL_CASES = ['pericardial-effusion-moderate', 'pericardial-effusion-large'];
const mm = (s: Span | null): number => s?.mm ?? 0;
const each = (id: string, view: ViewId, check: (slice: ReturnType<typeof cut>, phase: number) => void): void => {
  const c = namedCondition(id);
  expect(c.shownIn.map((s) => s.view), id).toContain(view);
  for (const s of phasesOf(c.conditions)) check(cut(view, s), s.cardiac);
};
/** Whether a span lies in the image: a 90° sector as deep as the condition says the view must be. */
const inImage = (id: string, view: ViewId, s: Span): boolean => {
  const { depthMm } = namedCondition(id).shownIn.find((x) => x.view === view)!;
  return [s.from, s.to].every((p) => Math.hypot(p.lateral, p.depth) <= depthMm && Math.abs(p.lateral) <= p.depth);
};

describe('pericardial fluid', () => {
  for (const id of PERICARDIAL_CASES) {
    for (const view of ['plax', 'subcostal-4c', 'a4c', 'psax-pm'] as const) {
      it(`${id}: at least 1 cm between heart and pericardium in ${view}, all through the beat`, () => {
        each(id, view, (slice, phase) => {
          const d = pericardialDepth(slice);
          expect(mm(d), `phase ${phase}`).toBeGreaterThanOrEqual(PERICARDIAL_CASE_MM);
          expect(inImage(id, view, d!), `phase ${phase}`).toBe(true);
        });
      });
    }

    it(`${id}: is as deep behind the left ventricle at end-diastole as its setting says`, () => {
      const { conditions } = namedCondition(id);
      const d = pericardialDepth(cut('plax', phasesOf(conditions)[0]!), ['lv-wall']);
      expect(Math.abs(mm(d) - conditions.pericardialFluid.posteriorMm)).toBeLessThanOrEqual(2);
    });
  }

  it('is moderate under 2 cm and large over 2 cm', () => {
    const depth = (id: string): number => mm(pericardialDepth(cut('plax', phasesOf(namedCondition(id).conditions)[0]!), ['lv-wall']));
    expect(depth('pericardial-effusion-moderate')).toBeLessThan(20);
    expect(depth('pericardial-effusion-large')).toBeGreaterThan(20);
  });
});

describe('pericardial and left pleural fluid are told apart by the descending aorta (PLAX)', () => {
  for (const id of PERICARDIAL_CASES) {
    it(`${id} lies in front of it and never behind`, () => {
      each(id, 'plax', (slice, phase) => {
        const { inFront, behind } = atDescendingAorta(slice, 'pericardial-fluid');
        expect(descendingAorta(slice), `phase ${phase}`).toBeDefined();
        expect(mm(inFront), `phase ${phase}`).toBeGreaterThanOrEqual(5);
        expect(inImage(id, 'plax', inFront!), `phase ${phase}`).toBe(true);
        expect(behind, `phase ${phase}`).toBeNull();
        expect(atDescendingAorta(slice, 'pleural-fluid-left')).toEqual({ inFront: null, behind: null });
      });
    });
  }

  it('left pleural fluid lies behind it and never in front', () => {
    each('pleural-effusion-left', 'plax', (slice, phase) => {
      const { inFront, behind } = atDescendingAorta(slice, 'pleural-fluid-left');
      expect(mm(behind), `phase ${phase}`).toBeGreaterThanOrEqual(PLEURAL_CASE_MM);
      expect(inImage('pleural-effusion-left', 'plax', behind!), `phase ${phase}`).toBe(true);
      expect(inFront, `phase ${phase}`).toBeNull();
      expect(atDescendingAorta(slice, 'pericardial-fluid')).toEqual({ inFront: null, behind: null });
    });
  });
});

describe('pleural fluid beside the heart', () => {
  it('right: beside the right heart in the subcostal four-chamber view', () => {
    each('pleural-effusion-right', 'subcostal-4c', (slice, phase) => {
      const s = pleuralBesideHeart(slice, 'right');
      expect(mm(s), `phase ${phase}`).toBeGreaterThanOrEqual(PLEURAL_CASE_MM);
      expect(['ra-wall', 'rv-wall']).toContain(s!.wall);
      expect(inImage('pleural-effusion-right', 'subcostal-4c', s!), `phase ${phase}`).toBe(true);
      expect(pleuralBesideHeart(slice, 'left')).toBeNull();
    });
  });

  it('left: beside the left heart in the apical four-chamber view', () => {
    each('pleural-effusion-left', 'a4c', (slice, phase) => {
      const s = pleuralBesideHeart(slice, 'left');
      expect(mm(s), `phase ${phase}`).toBeGreaterThanOrEqual(PLEURAL_CASE_MM);
      expect(['lv-wall', 'la-wall']).toContain(s!.wall);
      expect(inImage('pleural-effusion-left', 'a4c', s!), `phase ${phase}`).toBe(true);
      expect(pleuralBesideHeart(slice, 'right')).toBeNull();
    });
  });
});

describe('the normal heart', () => {
  it('meets none of the criteria in any view at any phase', () => {
    expect(namedCondition('normal').conditions).toEqual(NORMAL_CONDITIONS);
    for (const view of VIEW_IDS) {
      for (const s of phasesOf(NORMAL_CONDITIONS)) {
        const slice = cut(view, s);
        expect(slice.regions.filter((r) => r.kind === 'fluid')).toEqual([]);
        expect(pericardialDepth(slice)).toBeNull();
        for (const f of FLUIDS) expect(atDescendingAorta(slice, f)).toEqual({ inFront: null, behind: null });
        for (const side of ['left', 'right'] as const) expect(pleuralBesideHeart(slice, side)).toBeNull();
      }
    }
  });
});
