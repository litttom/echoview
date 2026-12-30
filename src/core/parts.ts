/**
 * The part schema slicing relies on (S1, B3) and the anatomy model fills (A1).
 *
 * Every part is one closed, consistently wound, outward-facing triangle mesh
 * in the patient frame (mm). A cut through a closed mesh gives closed
 * polygons; parts nest (`inside`): a cavity sits inside its wall, so a slice
 * draws the wall first and the cavity over it (`drawOrder`).
 */
export type TissueKind = 'tissue' | 'blood' | 'fluid';

export interface PartMesh {
  /** Flat x,y,z vertex coordinates, patient frame, mm. */
  readonly positions: ArrayLike<number>;
  /** Triangles as vertex index triples, counter-clockwise seen from outside. */
  readonly indices: ArrayLike<number>;
}

export interface Part {
  /** Stable kebab-case id, e.g. `lv-wall`, `lv-cavity`, `mitral-valve`. */
  readonly id: string;
  /** Display name for labels and the quiz, e.g. "Left ventricle". */
  readonly label: string;
  /** `#rrggbb`, used in 3D and in the 2D slice. */
  readonly colour: string;
  /** Tissue (myocardium, valve, vessel wall), blood (a cavity or lumen) or fluid (an effusion, only in some states). */
  readonly kind: TissueKind;
  /** Id of the part this one lies inside (a cavity inside its wall). */
  readonly inside?: string;
  readonly mesh: PartMesh;
}

export type MeshIssue =
  | 'empty'
  | 'index-out-of-range'
  | 'degenerate-triangle'
  | 'open-edge'
  | 'non-manifold-edge'
  | 'inconsistent-winding'
  | 'inward-facing';

/** Signed enclosed volume, mm³: positive for an outward-facing closed mesh. */
export function meshVolume(m: PartMesh): number {
  const p = m.positions;
  const ix = m.indices;
  let v6 = 0;
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = 3 * ix[t]!;
    const b = 3 * ix[t + 1]!;
    const c = 3 * ix[t + 2]!;
    const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
    const bx = p[b]!, by = p[b + 1]!, bz = p[b + 2]!;
    const cx = p[c]!, cy = p[c + 1]!, cz = p[c + 2]!;
    v6 += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v6 / 6;
}

/**
 * What stops a mesh being sliceable; `[]` means closed (every edge in exactly
 * two triangles), consistently wound (the two use it in opposite directions)
 * and outward-facing (positive volume). Vertices are matched by index, so
 * shared corners must share an index.
 */
export function checkMesh(m: PartMesh): MeshIssue[] {
  const issues = new Set<MeshIssue>();
  const n = Math.floor(m.positions.length / 3);
  const ix = m.indices;
  if (n === 0 || ix.length < 3) return ['empty'];
  if (ix.length % 3 !== 0) issues.add('index-out-of-range');
  // directed edge "a>b" -> count; undirected key "min,max" -> uses
  const directed = new Map<string, number>();
  const undirected = new Map<string, number>();
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const tri = [ix[t]!, ix[t + 1]!, ix[t + 2]!];
    if (tri.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) {
      issues.add('index-out-of-range');
      continue;
    }
    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) {
      issues.add('degenerate-triangle');
      continue;
    }
    for (let e = 0; e < 3; e++) {
      const a = tri[e]!;
      const b = tri[(e + 1) % 3]!;
      const d = `${a}>${b}`;
      directed.set(d, (directed.get(d) ?? 0) + 1);
      const u = a < b ? `${a},${b}` : `${b},${a}`;
      undirected.set(u, (undirected.get(u) ?? 0) + 1);
    }
  }
  for (const [u, count] of undirected) {
    if (count === 1) issues.add('open-edge');
    else if (count > 2) issues.add('non-manifold-edge');
    else {
      const [a, b] = u.split(',');
      if ((directed.get(`${a}>${b}`) ?? 0) !== 1) issues.add('inconsistent-winding');
    }
  }
  if (issues.size === 0 && meshVolume(m) <= 0) issues.add('inward-facing');
  return [...issues];
}

const COLOUR = /^#[0-9a-fA-F]{6}$/;

/** Problems with a set of parts as one model; `[]` means usable. Messages name the part. */
export function validateParts(parts: readonly Part[]): string[] {
  const out: string[] = [];
  const byId = new Map<string, Part>();
  for (const p of parts) {
    if (byId.has(p.id)) out.push(`${p.id}: duplicate id`);
    else byId.set(p.id, p);
    if (!p.label) out.push(`${p.id}: empty label`);
    if (!COLOUR.test(p.colour)) out.push(`${p.id}: colour must be #rrggbb, got "${p.colour}"`);
    if (p.kind !== 'tissue' && p.kind !== 'blood' && p.kind !== 'fluid') out.push(`${p.id}: kind must be tissue, blood or fluid, got "${String(p.kind)}"`);
    for (const issue of checkMesh(p.mesh)) out.push(`${p.id}: mesh ${issue}`);
  }
  for (const p of byId.values()) {
    if (p.inside === undefined) continue;
    if (!byId.has(p.inside)) {
      out.push(`${p.id}: inside unknown part "${p.inside}"`);
      continue;
    }
    const seen = new Set([p.id]);
    for (let q = byId.get(p.inside); q; q = q.inside === undefined ? undefined : byId.get(q.inside)) {
      if (seen.has(q.id)) {
        out.push(`${p.id}: nesting cycle through "${q.id}"`);
        break;
      }
      seen.add(q.id);
    }
  }
  return out;
}

/**
 * Part ids in painting order for a slice: containers before what they
 * contain (by nesting depth), ties in input order. Assumes `validateParts` passed.
 */
export function drawOrder(parts: readonly Part[]): string[] {
  const byId = new Map(parts.map((p) => [p.id, p] as const));
  const depth = (p: Part): number => {
    let d = 0;
    for (let q = p; q.inside !== undefined && d <= parts.length; d++) {
      const next = byId.get(q.inside);
      if (!next) break;
      q = next;
    }
    return d;
  };
  return parts
    .map((p, i) => ({ id: p.id, d: depth(p), i }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map((x) => x.id);
}
