import { beforeAll, describe, expect, it } from 'vitest';
import { checkMesh, makePose, planeFromPose, type Part, type PartMesh } from '../../src/core';
import {
  box,
  combine,
  ellipsoid,
  inverted,
  octahedron,
  pickRegion,
  type Slice,
  pointInPolygon,
  sliceMesh,
  sliceParts,
  tube,
} from '../../src/slice/geometry';
import { area, axialPlane, corners, expectNoRepeats, expectRing } from './helpers';

/** The mesh with every triangle of its +x face (all vertices at the largest x) removed: open across z = 0. */
function withoutPlusXFace(m: PartMesh): PartMesh {
  const ix = Array.from(m.indices);
  let maxX = -Infinity;
  for (let i = 0; i < m.positions.length; i += 3) maxX = Math.max(maxX, m.positions[i]!);
  const keep: number[] = [];
  for (let t = 0; t < ix.length; t += 3) {
    const onFace = [0, 1, 2].every((k) => Math.abs(m.positions[3 * ix[t + k]!]! - maxX) < 1e-9);
    if (!onFace) keep.push(ix[t]!, ix[t + 1]!, ix[t + 2]!);
  }
  return { positions: m.positions, indices: keep };
}

const totalArea = (polys: { outer: { lateral: number; depth: number }[]; holes: { lateral: number; depth: number }[][] }[]) =>
  polys.reduce((s, p) => s + area(p.outer) + p.holes.reduce((h, r) => h + area(r), 0), 0);

describe('test solids', () => {
  it('are closed, consistently wound, outward-facing meshes', () => {
    const solids: [string, PartMesh][] = [
      ['box', box([0, 50, 0], [20, 30, 40])],
      ['octahedron', octahedron([0, 50, 0], 10)],
      ['ellipsoid', ellipsoid([0, 50, 0], [20, 15, 10])],
      ['tube', tube([0, 50, 0], 20, 10, 40)],
      ['hollow sphere', combine(ellipsoid([0, 0, 0], [30, 30, 30]), inverted(ellipsoid([0, 0, 0], [20, 20, 20])))],
      ['two boxes', combine(box([-30, 50, 0], [10, 10, 10]), box([30, 50, 0], [10, 10, 10]))],
    ];
    for (const [name, m] of solids) expect(checkMesh(m), name).toEqual([]);
  });
});

describe('sliceMesh: known planes give the expected polygons', () => {
  it('cuts a box across the middle into its rectangle, in sector coordinates', () => {
    // box x -10..10, y 35..65, z -20..20; plane z = 0, lateral = x, depth = y
    const { polygons, openChains } = sliceMesh(box([0, 50, 0], [20, 30, 40]), axialPlane(0));
    expect(openChains).toBe(0);
    expect(polygons).toHaveLength(1);
    expect(polygons[0]!.holes).toEqual([]);
    expectRing(polygons[0]!.outer, [[-10, 35], [10, 35], [10, 65], [-10, 65]]);
    expect(area(polygons[0]!.outer)).toBeCloseTo(600, 6);
  });

  it('places the polygon by the pose: apex offset in depth, marker side gives the sign of lateral', () => {
    // box x -5..15, y 40..60; apex at y = 10 so depth = y - 10
    const m = box([5, 50, 0], [20, 20, 20]);
    const left = sliceMesh(m, planeFromPose(makePose([0, 10, 0], [0, 1, 0], [1, 0, 0])));
    expectRing(left.polygons[0]!.outer, [[-5, 30], [15, 30], [15, 50], [-5, 50]]);
    const right = sliceMesh(m, planeFromPose(makePose([0, 10, 0], [0, 1, 0], [-1, 0, 0])));
    expectRing(right.polygons[0]!.outer, [[-15, 30], [5, 30], [5, 50], [-15, 50]]);
  });

  it('orients every outer ring counter-clockwise in (lateral, depth), whatever the pose', () => {
    const m = box([0, 50, 0], [20, 30, 40]);
    for (const marker of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const { polygons } = sliceMesh(m, planeFromPose(makePose([0, 0, 0], [0, 1, 0], marker)));
      expect(polygons).toHaveLength(1);
      expect(area(polygons[0]!.outer), `marker ${marker}`).toBeGreaterThan(0);
    }
  });

  it('cuts a box through two opposite edges into the diagonal rectangle', () => {
    // cube x,z -10..10, y 40..60; plane holds the edges (-10,y,-10) and (10,y,10)
    const s = Math.SQRT1_2;
    const plane = planeFromPose(makePose([0, 0, 0], [0, 1, 0], [s, 0, s]));
    const { polygons } = sliceMesh(box([0, 50, 0], [20, 20, 20]), plane);
    expect(polygons).toHaveLength(1);
    const a = 20 * s;
    expectRing(polygons[0]!.outer, [[-a, 40], [a, 40], [a, 60], [-a, 60]]);
    expectNoRepeats(polygons[0]!.outer);
  });

  it('cuts an octahedron through its four equator vertices into exactly those four corners', () => {
    const { polygons } = sliceMesh(octahedron([0, 50, 0], 10), axialPlane(0));
    expect(polygons).toHaveLength(1);
    expect(polygons[0]!.outer).toHaveLength(4);
    expectRing(polygons[0]!.outer, [[0, 40], [10, 50], [0, 60], [-10, 50]]);
  });

  it('leaves no sliver when the plane is a rounding error away from vertices', () => {
    for (const z of [1e-12, -1e-12]) {
      const { polygons } = sliceMesh(octahedron([0, 50, 0], 10), axialPlane(z));
      expect(polygons, `z = ${z}`).toHaveLength(1);
      expect(corners(polygons[0]!.outer)).toHaveLength(4);
      expectNoRepeats(polygons[0]!.outer);
    }
  });

  it('gives a plane lying on a face either the face or nothing, never a degenerate polygon', () => {
    for (const z of [20, -20]) {
      const { polygons, openChains } = sliceMesh(box([0, 50, 0], [20, 30, 40]), axialPlane(z));
      expect(openChains).toBe(0);
      expect([0, 600], `z = ${z}`).toContain(Math.round(totalArea(polygons)));
      for (const p of polygons) {
        expect(area(p.outer)).toBeGreaterThan(1e-6);
        expectNoRepeats(p.outer);
      }
    }
  });

  it('gives nothing for a plane touching a solid only at a vertex or along an edge', () => {
    expect(sliceMesh(octahedron([0, 50, 0], 10), axialPlane(10)).polygons).toEqual([]);
    const s = Math.SQRT1_2;
    // plane x + z = 20 holds the cube's edge (10, y, 10) and nothing else of it
    const edgePlane = planeFromPose(makePose([10, 0, 10], [0, 1, 0], [s, 0, -s]));
    expect(sliceMesh(box([0, 50, 0], [20, 20, 20]), edgePlane).polygons).toEqual([]);
  });

  it('gives nothing for a plane that misses', () => {
    const r = sliceMesh(box([0, 50, 0], [20, 30, 40]), axialPlane(100));
    expect(r.polygons).toEqual([]);
    expect(r.openChains).toBe(0);
  });

  it('approximates a sphere cut by its circle', () => {
    const m = ellipsoid([0, 50, 0], [25, 25, 25], 64, 32);
    for (const z of [0, 10]) {
      const r = Math.sqrt(625 - z * z);
      const { polygons } = sliceMesh(m, axialPlane(z));
      expect(polygons).toHaveLength(1);
      expect(area(polygons[0]!.outer) / (Math.PI * r * r)).toBeGreaterThan(0.98);
      expect(area(polygons[0]!.outer) / (Math.PI * r * r)).toBeLessThanOrEqual(1.0001);
      for (const p of polygons[0]!.outer) expect(Math.hypot(p.lateral, p.depth - 50)).toBeLessThanOrEqual(r + 1e-9);
    }
  });
});

describe('sliceMesh: holes and nesting', () => {
  it('cuts a tube across its axis into a ring: one outer, one clockwise hole', () => {
    const { polygons } = sliceMesh(tube([0, 50, 0], 20, 10, 40, 32), axialPlane(0));
    expect(polygons).toHaveLength(1);
    const [p] = polygons;
    expect(p!.holes).toHaveLength(1);
    expect(area(p!.outer)).toBeGreaterThan(0);
    expect(area(p!.holes[0]!)).toBeLessThan(0);
    const ngon = (r: number) => 16 * r * r * Math.sin((2 * Math.PI) / 32);
    expect(area(p!.outer)).toBeCloseTo(ngon(20), 6);
    expect(-area(p!.holes[0]!)).toBeCloseTo(ngon(10), 6);
    for (const q of p!.holes[0]!) expect(Math.hypot(q.lateral, q.depth - 50)).toBeCloseTo(10, 6);
  });

  it('keeps an island inside a hole as its own polygon', () => {
    const c = [0, 50, 0] as const;
    const m = combine(
      ellipsoid(c, [30, 30, 30], 48, 24),
      inverted(ellipsoid(c, [20, 20, 20], 48, 24)),
      ellipsoid(c, [10, 10, 10], 48, 24),
    );
    const { polygons } = sliceMesh(m, axialPlane(3));
    expect(polygons).toHaveLength(2);
    const shell = polygons.find((p) => p.holes.length === 1);
    const island = polygons.find((p) => p.holes.length === 0);
    expect(shell).toBeDefined();
    expect(island).toBeDefined();
    expect(pointInPolygon({ lateral: 0, depth: 50 }, island!)).toBe(true);
    expect(pointInPolygon({ lateral: 0, depth: 50 }, shell!)).toBe(false);
    expect(pointInPolygon({ lateral: 25, depth: 50 }, shell!)).toBe(true);
  });

  it('gives separate solids in one mesh separate polygons', () => {
    const m = combine(box([-30, 50, 0], [10, 10, 10]), box([30, 50, 0], [10, 10, 10]));
    const { polygons } = sliceMesh(m, axialPlane(0));
    expect(polygons).toHaveLength(2);
    expect(polygons.every((p) => p.holes.length === 0 && area(p.outer) > 0)).toBe(true);
  });

  it('reports an open mesh instead of throwing', () => {
    const m = withoutPlusXFace(box([0, 50, 0], [20, 30, 40]));
    const r = sliceMesh(m, axialPlane(0));
    expect(r.openChains).toBeGreaterThan(0);
  });
});

describe('sliceParts: labelled regions', () => {
  let wall: Part, cavity: Part, far: Part;
  let slice: Slice;
  beforeAll(() => {
    wall = { id: 'lv-wall', label: 'Left ventricle wall', colour: '#aa3344', kind: 'tissue', mesh: box([0, 50, 0], [40, 40, 40]) };
    cavity = {
      id: 'lv-cavity',
      label: 'Left ventricle',
      colour: '#220011',
      kind: 'blood',
      inside: 'lv-wall',
      mesh: box([0, 50, 0], [20, 20, 20]),
    };
    far = { id: 'far', label: 'Far away', colour: '#00ff00', kind: 'tissue', mesh: box([0, 50, 200], [10, 10, 10]) };
    slice = sliceParts([cavity, far, wall], axialPlane(0));
  });

  it('returns cut parts only, containers first, carrying id, label, colour and kind', () => {
    expect(slice.regions.map((r) => r.partId)).toEqual(['lv-wall', 'lv-cavity']);
    const [w, c] = slice.regions;
    expect(w).toMatchObject({ label: 'Left ventricle wall', colour: '#aa3344', kind: 'tissue' });
    expect(c).toMatchObject({ label: 'Left ventricle', colour: '#220011', kind: 'blood' });
    expectRing(c!.polygons[0]!.outer, [[-10, 40], [10, 40], [10, 60], [-10, 60]]);
    expect(slice.warnings).toEqual([]);
  });

  it('puts each label anchor where that part shows: in its polygon, not under a part inside it', () => {
    const [w, c] = slice.regions;
    expect(w!.polygons.some((p) => pointInPolygon(w!.anchor, p))).toBe(true);
    expect(c!.polygons.some((p) => pointInPolygon(w!.anchor, p))).toBe(false);
    expect(c!.polygons.some((p) => pointInPolygon(c!.anchor, p))).toBe(true);
  });

  it('picks the topmost region under a point', () => {
    expect(pickRegion(slice, { lateral: 0, depth: 50 })?.partId).toBe('lv-cavity');
    expect(pickRegion(slice, { lateral: 15, depth: 50 })?.partId).toBe('lv-wall');
    expect(pickRegion(slice, { lateral: 100, depth: 50 })).toBeUndefined();
  });

  it('names a part whose mesh is open in a warning, and still slices the rest', () => {
    const broken: Part = { ...far, id: 'broken', mesh: withoutPlusXFace(wall.mesh) };
    const s = sliceParts([wall, broken], axialPlane(0));
    expect(s.regions.map((r) => r.partId)).toContain('lv-wall');
    expect(s.warnings.join(' ')).toContain('broken');
  });
});

it('closed pieces of one part that overlap a little lie side by side: neither is a hole in the other (valve leaflets)', () => {
  // the small box's long left side lies inside the big one, the rest of it outside
  const part = combine(box([0, 50, 0], [40, 40, 40]), box([24, 50, 0], [10, 30, 10]));
  const { polygons } = sliceMesh(part, axialPlane());
  expect(polygons).toHaveLength(2);
  expect(polygons.flatMap((p) => p.holes)).toEqual([]);
  expect(totalArea(polygons)).toBeCloseTo(40 * 40 + 10 * 30, 3);
});
