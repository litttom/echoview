/**
 * Simple closed test solids (patient frame, mm) for tests and the debug page.
 * Every mesh is closed, consistently wound and outward-facing, with shared
 * corners sharing an index, so it passes `checkMesh`.
 */
import type { PartMesh, Vec3 } from '../../core';

interface Builder {
  positions: number[];
  indices: number[];
}

const vert = (b: Builder, x: number, y: number, z: number): number => {
  b.positions.push(x, y, z);
  return b.positions.length / 3 - 1;
};

/** Axis-aligned box centred on `c` with side lengths `size` (x, y, z). */
export function box(c: Vec3, size: Vec3): PartMesh {
  const b: Builder = { positions: [], indices: [] };
  // vertex i: bit 0 = +x, bit 1 = +y, bit 2 = +z
  for (let i = 0; i < 8; i++) {
    vert(
      b,
      c[0] + (i & 1 ? 0.5 : -0.5) * size[0],
      c[1] + (i & 2 ? 0.5 : -0.5) * size[1],
      c[2] + (i & 4 ? 0.5 : -0.5) * size[2],
    );
  }
  const quads = [
    [0, 2, 3, 1], // -z
    [4, 5, 7, 6], // +z
    [0, 1, 5, 4], // -y
    [2, 6, 7, 3], // +y
    [0, 4, 6, 2], // -x
    [1, 3, 7, 5], // +x
  ] as const;
  for (const [p, q, r, s] of quads) b.indices.push(p, q, r, p, r, s);
  return b;
}

/** Regular octahedron centred on `c`, vertices at distance `r` along each axis. */
export function octahedron(c: Vec3, r: number): PartMesh {
  const b: Builder = { positions: [], indices: [] };
  const px = vert(b, c[0] + r, c[1], c[2]);
  const nx = vert(b, c[0] - r, c[1], c[2]);
  const py = vert(b, c[0], c[1] + r, c[2]);
  const ny = vert(b, c[0], c[1] - r, c[2]);
  const pz = vert(b, c[0], c[1], c[2] + r);
  const nz = vert(b, c[0], c[1], c[2] - r);
  for (const sx of [1, -1]) {
    for (const sy of [1, -1]) {
      for (const sz of [1, -1]) {
        const x = sx > 0 ? px : nx;
        const y = sy > 0 ? py : ny;
        const z = sz > 0 ? pz : nz;
        // (x, y, z) is counter-clockwise from outside in the (+,+,+) octant; odd sign flips mirror it
        if (sx * sy * sz > 0) b.indices.push(x, y, z);
        else b.indices.push(x, z, y);
      }
    }
  }
  return b;
}

/** UV ellipsoid centred on `c` with semi-axes `radii` (x, y, z); poles on the z axis. */
export function ellipsoid(c: Vec3, radii: Vec3, segments = 32, rings = 16): PartMesh {
  const b: Builder = { positions: [], indices: [] };
  const north = vert(b, c[0], c[1], c[2] + radii[2]);
  const ring: number[][] = [];
  for (let i = 1; i < rings; i++) {
    const th = (Math.PI * i) / rings;
    const row: number[] = [];
    for (let j = 0; j < segments; j++) {
      const ph = (2 * Math.PI * j) / segments;
      row.push(
        vert(
          b,
          c[0] + radii[0] * Math.sin(th) * Math.cos(ph),
          c[1] + radii[1] * Math.sin(th) * Math.sin(ph),
          c[2] + radii[2] * Math.cos(th),
        ),
      );
    }
    ring.push(row);
  }
  const south = vert(b, c[0], c[1], c[2] - radii[2]);
  const at = (row: number[], j: number) => row[j % segments]!;
  const top = ring[0]!;
  const bottom = ring[ring.length - 1]!;
  for (let j = 0; j < segments; j++) {
    b.indices.push(north, at(top, j), at(top, j + 1));
    b.indices.push(south, at(bottom, j + 1), at(bottom, j));
  }
  for (let i = 0; i + 1 < ring.length; i++) {
    const u = ring[i]!;
    const l = ring[i + 1]!;
    for (let j = 0; j < segments; j++) {
      b.indices.push(at(u, j), at(l, j), at(l, j + 1), at(u, j), at(l, j + 1), at(u, j + 1));
    }
  }
  return b;
}

/**
 * Thick-walled tube (hollow cylinder) centred on `c`, axis along z, closed by
 * flat annular ends. The walls have `stacks` bands (default 2), so a cut
 * across the middle runs through vertices.
 */
export function tube(c: Vec3, outerRadius: number, innerRadius: number, height: number, segments = 32, stacks = 2): PartMesh {
  if (!(innerRadius > 0 && outerRadius > innerRadius && height > 0 && stacks >= 1)) {
    throw new Error('tube needs 0 < inner < outer, height > 0 and stacks >= 1');
  }
  const b: Builder = { positions: [], indices: [] };
  const ringAt = (r: number, z: number) => {
    const row: number[] = [];
    for (let j = 0; j < segments; j++) {
      const ph = (2 * Math.PI * j) / segments;
      row.push(vert(b, c[0] + r * Math.cos(ph), c[1] + r * Math.sin(ph), c[2] + z));
    }
    return row;
  };
  // rows from top (+z) to bottom (-z)
  const levels = Array.from({ length: stacks + 1 }, (_, i) => height / 2 - (height * i) / stacks);
  const outer = levels.map((z) => ringAt(outerRadius, z));
  const inner = levels.map((z) => ringAt(innerRadius, z));
  const at = (row: number[], j: number) => row[j % segments]!;
  for (let j = 0; j < segments; j++) {
    const k = j + 1;
    for (let i = 0; i < stacks; i++) {
      const [ou, ol, iu, il] = [outer[i]!, outer[i + 1]!, inner[i]!, inner[i + 1]!];
      // outer wall faces away from the axis, inner wall faces it
      b.indices.push(at(ou, j), at(ol, j), at(ol, k), at(ou, j), at(ol, k), at(ou, k));
      b.indices.push(at(iu, j), at(il, k), at(il, j), at(iu, j), at(iu, k), at(il, k));
    }
    const [ot, it, ob, ib] = [outer[0]!, inner[0]!, outer[stacks]!, inner[stacks]!];
    // top end (+z) and bottom end (-z)
    b.indices.push(at(ot, j), at(ot, k), at(it, k), at(ot, j), at(it, k), at(it, j));
    b.indices.push(at(ob, j), at(ib, k), at(ob, k), at(ob, j), at(ib, j), at(ib, k));
  }
  return b;
}

/** The same surface facing the other way: an inner shell (a cavity) for `combine`. */
export function inverted(m: PartMesh): PartMesh {
  const ix = Array.from(m.indices);
  for (let t = 0; t + 2 < ix.length; t += 3) [ix[t + 1], ix[t + 2]] = [ix[t + 2]!, ix[t + 1]!];
  return { positions: Array.from(m.positions), indices: ix };
}

/** Several shells as one mesh (e.g. a solid with an `inverted` cavity, or separate pieces). */
export function combine(...meshes: PartMesh[]): PartMesh {
  const b: Builder = { positions: [], indices: [] };
  for (const m of meshes) {
    const base = b.positions.length / 3;
    for (let i = 0; i < m.positions.length; i++) b.positions.push(m.positions[i]!);
    for (let i = 0; i < m.indices.length; i++) b.indices.push(base + m.indices[i]!);
  }
  return b;
}
