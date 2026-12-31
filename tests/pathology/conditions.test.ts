import { describe, expect, it } from 'vitest';
import { NORMAL_CONDITIONS, changedConditions } from '../../src/core';
import { MODELLED_CONDITIONS } from '../../src/anatomy';
import { FINDINGS, NAMED_CONDITIONS, PERICARDIAL_CASE_MM, namedCondition } from '../../src/pathology';
import { VIEW_IDS } from '../../src/views';

/** The named conditions as data (plan step P2; criteria in docs/fusic-reference.md). */

describe('named conditions', () => {
  it('hold the normal heart, pericardial fluid and pleural fluid on each side', () => {
    expect(namedCondition('normal')).toMatchObject({ conditions: NORMAL_CONDITIONS, findings: [], shownIn: [] });
    for (const id of ['pericardial-effusion-moderate', 'pericardial-effusion-large']) expect(namedCondition(id).findings).toEqual(['pericardial-fluid']);
    for (const id of ['pleural-effusion-left', 'pleural-effusion-right']) expect(namedCondition(id).findings).toEqual(['pleural-fluid']);
    expect(() => namedCondition('nothing')).toThrow(/nothing/);
  });

  it('have their own ids and names, known findings and views, and only settings the model answers to', () => {
    expect(NAMED_CONDITIONS.length).toBeGreaterThan(0);
    for (const key of ['id', 'name'] as const) expect(new Set(NAMED_CONDITIONS.map((c) => c[key])).size).toBe(NAMED_CONDITIONS.length);
    for (const c of NAMED_CONDITIONS) {
      expect(c.id).toMatch(/^[a-z]+(-[a-z0-9]+)*$/);
      for (const f of c.findings) expect(FINDINGS).toContain(f);
      for (const s of c.shownIn) expect(VIEW_IDS).toContain(s.view);
      expect(c.shownIn.length > 0, c.id).toBe(c.findings.length > 0);
      for (const p of changedConditions(c.conditions)) expect(MODELLED_CONDITIONS, c.id).toContain(p);
    }
  });

  it('say yes to a fluid question exactly when that fluid is set, from 1 cm of pericardial fluid', () => {
    expect(NAMED_CONDITIONS.length).toBeGreaterThan(0);
    for (const { id, conditions: c, findings } of NAMED_CONDITIONS) {
      const pericardial = Math.max(c.pericardialFluid.posteriorMm, c.pericardialFluid.anteriorMm);
      expect(findings.includes('pericardial-fluid'), id).toBe(pericardial > 0);
      if (pericardial > 0) expect(c.pericardialFluid.posteriorMm, id).toBeGreaterThanOrEqual(PERICARDIAL_CASE_MM);
      expect(findings.includes('pleural-fluid'), id).toBe(c.pleuralFluid.leftMm > 0 || c.pleuralFluid.rightMm > 0);
    }
  });

  it('teach no tamponade', () => {
    expect(NAMED_CONDITIONS.length).toBeGreaterThan(0);
    for (const c of NAMED_CONDITIONS) expect(`${c.id} ${c.name}`).not.toMatch(/tamponade/i);
  });
});
