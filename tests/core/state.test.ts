import { describe, expect, it } from 'vitest';
import {
  END_DIASTOLE,
  NORMAL_CONDITIONS,
  REST_STATE,
  conditionsKey,
  heartState,
  isRest,
  loopStates,
  withConditions,
} from '../../src/core';

/** The heart state (plan step K1, §4 decision 1): two clocks plus condition parameters as data. */

describe('heart state', () => {
  it('defaults to the normal heart at end-diastole and end-expiration', () => {
    expect(heartState()).toEqual(REST_STATE);
    expect(REST_STATE).toEqual({ cardiac: END_DIASTOLE, breathing: 0, conditions: NORMAL_CONDITIONS });
    expect(isRest(heartState())).toBe(true);
    expect(isRest(heartState({ cardiac: 0.3 }))).toBe(false);
    expect(isRest(heartState({ breathing: 0.3 }))).toBe(false);
    expect(isRest(heartState({ conditions: withConditions({ lv: { size: 1.4 } }) }))).toBe(false);
  });

  it('keeps the two clocks apart and wraps each to one cycle', () => {
    expect(heartState({ cardiac: 1.25, breathing: -0.25 })).toMatchObject({ cardiac: 0.25, breathing: 0.75 });
    expect(isRest(heartState({ cardiac: 2, breathing: 1 }))).toBe(true);
  });

  it('expresses every row of docs/fusic-reference.md section 4 as separate parameters', () => {
    const rows = {
      'LV dilated': withConditions({ lv: { size: 1.4 } }),
      'LV impaired': withConditions({ lv: { inward: 0.35, lengthwise: 0.5 } }),
      'RV dilated, volume': withConditions({ rv: { size: 1.5 }, septum: { diastole: 1 } }),
      'RV dilated, pressure': withConditions({ rv: { size: 1.5 }, septum: { diastole: 1, systole: 1 } }),
      'RV impaired': withConditions({ rv: { inward: 0.4, lengthwise: 0.5 } }),
      'Low preload': withConditions({ lv: { size: 0.8, inward: 1.3 }, rv: { size: 0.8 }, ivc: { size: 0.45, collapse: 0.8 } }),
      'Pericardial fluid': withConditions({ pericardialFluid: { posteriorMm: 12 } }),
      'Pleural fluid, left': withConditions({ pleuralFluid: { leftMm: 30 } }),
      'Pleural fluid, right': withConditions({ pleuralFluid: { rightMm: 30 } }),
    };
    const keys = Object.values(rows).map(conditionsKey);
    expect(new Set([...keys, conditionsKey(NORMAL_CONDITIONS)]).size).toBe(keys.length + 1);
    // the parameters not named stay normal
    expect(rows['LV impaired'].rv).toEqual(NORMAL_CONDITIONS.rv);
    expect(rows['LV impaired'].lv.size).toBe(NORMAL_CONDITIONS.lv.size);
    expect(rows['Low preload'].ivc).toEqual({ size: 0.45, collapse: 0.8 });
    expect(rows['Pericardial fluid'].pleuralFluid).toEqual(NORMAL_CONDITIONS.pleuralFluid);
  });

  it('gives equal conditions one key, whatever order they were written in', () => {
    const a = withConditions({ lv: { size: 1.2, inward: 0.5 }, rv: { size: 1.1 } });
    const b = withConditions({ rv: { size: 1.1 }, lv: { inward: 0.5, size: 1.2 } });
    expect(conditionsKey(a)).toBe(conditionsKey(b));
  });

  it('refuses values that are not usable numbers', () => {
    expect(() => withConditions({ lv: { size: Number.NaN } })).toThrow(/lv\.size/);
    expect(() => withConditions({ lv: { size: 0 } })).toThrow(/lv\.size/);
    expect(() => withConditions({ pericardialFluid: { posteriorMm: -1 } })).toThrow(/pericardialFluid\.posteriorMm/);
    expect(() => withConditions({ ivc: { collapse: 1.5 } })).toThrow(/ivc\.collapse/);
    expect(() => heartState({ cardiac: Number.POSITIVE_INFINITY })).toThrow(/cardiac/);
  });

  it('cannot be changed after it is made', () => {
    expect(Object.isFrozen(NORMAL_CONDITIONS)).toBe(true);
    expect(Object.isFrozen(NORMAL_CONDITIONS.lv)).toBe(true);
    expect(Object.isFrozen(REST_STATE)).toBe(true);
  });
});

describe('loop of states', () => {
  it('starts at end-diastole and spaces the phases evenly over one beat', () => {
    const s = loopStates(NORMAL_CONDITIONS, { phases: 4, beatsPerBreath: 1 });
    expect(s.map((x) => x.cardiac)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(isRest(s[0]!)).toBe(true);
  });

  it('runs the breathing clock slower: several beats to a breath', () => {
    const s = loopStates(NORMAL_CONDITIONS, { phases: 4, beatsPerBreath: 3 });
    expect(s).toHaveLength(12);
    expect(s[4]!.cardiac).toBe(0);
    expect(s[4]!.breathing).toBeCloseTo(1 / 3, 9);
    expect(new Set(s.map((x) => x.cardiac)).size).toBe(4);
    expect(new Set(s.map((x) => x.breathing)).size).toBe(12);
  });
});
