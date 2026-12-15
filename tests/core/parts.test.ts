import { describe, expect, it } from 'vitest';
import { CARDIAC_PHASE, checkMesh, drawOrder, meshVolume, validateParts, type Part } from '../../src/core';
import { cube } from './helpers';

function flip(m: { positions: number[]; indices: number[] }, onlyFirst = false) {
  const idx = m.indices.slice();
  for (let t = 0; t < idx.length; t += 3) {
    if (onlyFirst && t > 0) break;
    [idx[t + 1], idx[t + 2]] = [idx[t + 2]!, idx[t + 1]!];
  }
  return { positions: m.positions, indices: idx };
}

describe('mesh checks slicing relies on', () => {
  it('accepts a closed, consistently wound, outward-facing mesh', () => {
    expect(checkMesh(cube())).toEqual([]);
  });

  it('measures enclosed volume, positive when outward-facing (10 mm cube = 1000 mm^3)', () => {
    expect(meshVolume(cube(10))).toBeCloseTo(1000, 6);
    expect(meshVolume(flip(cube(10)))).toBeCloseTo(-1000, 6);
  });

  it('reports an open mesh', () => {
    const m = cube();
    expect(checkMesh({ positions: m.positions, indices: m.indices.slice(6) })).toContain('open-edge');
  });

  it('reports an inward-facing mesh', () => {
    expect(checkMesh(flip(cube()))).toContain('inward-facing');
  });

  it('reports inconsistent winding', () => {
    expect(checkMesh(flip(cube(), true))).toContain('inconsistent-winding');
  });

  it('reports out-of-range indices and an empty mesh', () => {
    const m = cube();
    expect(checkMesh({ positions: m.positions, indices: [...m.indices.slice(3), 0, 1, 99] })).toContain('index-out-of-range');
    expect(checkMesh({ positions: [], indices: [] })).toContain('empty');
  });
});

describe('part schema', () => {
  const wall: Part = { id: 'lv-wall', label: 'Left ventricle', colour: '#c0392b', kind: 'tissue', mesh: cube(40) };
  const cavity: Part = {
    id: 'lv-cavity',
    label: 'LV cavity',
    colour: '#1a1a1a',
    kind: 'blood',
    inside: 'lv-wall',
    mesh: cube(20, 10, 10, 10),
  };

  it('accepts a wall with a cavity nested inside it', () => {
    expect(validateParts([wall, cavity])).toEqual([]);
  });

  it('rejects duplicate ids, unknown or cyclic nesting, bad colours and bad kinds', () => {
    expect(validateParts([wall, wall]).join()).toMatch(/duplicate/i);
    expect(validateParts([{ ...cavity, inside: 'nope' }]).join()).toMatch(/unknown/i);
    expect(validateParts([{ ...wall, inside: 'lv-cavity' }, cavity]).join()).toMatch(/cycle/i);
    expect(validateParts([{ ...wall, colour: 'red' }]).join()).toMatch(/colour/i);
    expect(validateParts([{ ...wall, kind: 'bone' as unknown as Part['kind'] }]).join()).toMatch(/kind/i);
  });

  it('names the part whose mesh is not closed', () => {
    const open = { ...wall, mesh: { positions: wall.mesh.positions, indices: Array.from(wall.mesh.indices).slice(6) } };
    expect(validateParts([open]).join()).toMatch(/lv-wall.*open-edge/);
  });

  it('draws containers before what they contain', () => {
    const pap: Part = { ...cavity, id: 'lv-papillary', kind: 'tissue', inside: 'lv-cavity' };
    expect(drawOrder([pap, cavity, wall])).toEqual(['lv-wall', 'lv-cavity', 'lv-papillary']);
  });
});

describe('cardiac phase', () => {
  it('v1 shows one static phase: end-diastole', () => {
    expect(CARDIAC_PHASE).toBe('end-diastole');
  });
});
