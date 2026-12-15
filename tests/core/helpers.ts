import { expect } from 'vitest';

type V3 = readonly [number, number, number];

/** Component-wise closeness for 3-vectors (default 6 decimal places). */
export function expectVec(actual: V3, expected: V3, digits = 6): void {
  expect(actual).toHaveLength(3);
  actual.forEach((c, i) => expect(c, `component ${i}`).toBeCloseTo(expected[i]!, digits));
}

/**
 * A closed, outward-wound axis-aligned box from (x0,y0,z0) with side `s` (mm).
 * Faces hand-checked: each quad's first triangle has its normal pointing out.
 */
export function cube(s = 10, x0 = 0, y0 = 0, z0 = 0): { positions: number[]; indices: number[] } {
  const positions: number[] = [];
  for (let i = 0; i < 8; i++) {
    positions.push(x0 + (i & 1 ? s : 0), y0 + (i & 2 ? s : 0), z0 + (i & 4 ? s : 0));
  }
  // vertex index = x + 2y + 4z (bits)
  const quads = [
    [0, 2, 3, 1], // z = 0, normal -z
    [4, 5, 7, 6], // z = s, normal +z
    [0, 1, 5, 4], // y = 0, normal -y
    [2, 6, 7, 3], // y = s, normal +y
    [0, 4, 6, 2], // x = 0, normal -x
    [1, 3, 7, 5], // x = s, normal +x
  ];
  const indices: number[] = [];
  for (const [a, b, c, d] of quads) indices.push(a!, b!, c!, a!, c!, d!);
  return { positions, indices };
}
