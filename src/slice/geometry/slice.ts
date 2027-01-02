/**
 * Slice geometry core (plan step S1): a scan plane through closed part meshes
 * gives labelled 2D polygons in sector coordinates (`PlanePoint`: lateral
 * along the marker, depth along the beam, mm, apex at 0,0).
 *
 * Pure and synchronous; no shading, no sector clipping (callers clip or test
 * with `isInSector`). Conventions, also in README.md:
 * - Outer rings are counter-clockwise in (lateral, depth) axes (positive
 *   shoelace area), holes clockwise. On screen (depth down) that reads mirrored.
 * - A vertex within `epsMm` of the plane counts as lying on its `normal` side.
 *   This symbolic perturbation makes cuts through vertices and edges exact and
 *   sliver-free: a plane only touching a solid gives nothing, and a plane lying
 *   on a face gives the face or nothing, depending on which side the solid is.
 * - Holes come from nesting in the cut: a ring inside an odd number of other
 *   rings is a hole of the smallest ring around it.
 */
import { drawOrder, patientToPlane, type Part, type PartMesh, type PlanePoint, type ScanPlane, type TissueKind } from '../../core';

/** One filled area: an outer ring and the holes in it. */
export interface SlicePolygon {
  readonly outer: PlanePoint[];
  readonly holes: PlanePoint[][];
}

export interface MeshSlice {
  readonly polygons: SlicePolygon[];
  /** Cut chains that did not close (the mesh is open or non-manifold where cut); left out of `polygons`. */
  readonly openChains: number;
}

/** A part's share of a slice, with what a label needs. */
export interface SliceRegion {
  readonly partId: string;
  readonly label: string;
  readonly colour: string;
  readonly kind: TissueKind;
  readonly polygons: SlicePolygon[];
  /** Where to put the label: well inside the part, and not under a part that lies inside it (for fluid: that is painted over it). */
  readonly anchor: PlanePoint;
}

export interface Slice {
  readonly plane: ScanPlane;
  /** Cut parts only, in painting order (containers before what they contain, see `drawOrder`). */
  readonly regions: SliceRegion[];
  /** Problems found while slicing, each naming the part. */
  readonly warnings: string[];
}

export interface SliceOptions {
  /** Distance (mm) within which a vertex counts as on the plane. Default 1e-7. */
  readonly epsMm?: number;
  /** What earlier cuts at this same plane found (`sliceMemo`), so a loop cuts still parts once. */
  readonly memo?: SliceMemo;
  /** Leave a label where the memo's last slice had it while that point still shows its structure (a loop's labels must not hop). */
  readonly steady?: boolean;
  /** Give the regions of these parts only, for a caller that has the others. */
  readonly only?: ReadonlySet<string>;
}

/** Results kept between slices at one plane. Never reuse it for another plane. */
export interface SliceMemo {
  readonly cuts: WeakMap<PartMesh, MeshSlice>;
  readonly anchors: Map<string, PlanePoint>;
}
export const sliceMemo = (): SliceMemo => ({ cuts: new WeakMap(), anchors: new Map() });

const DEFAULT_EPS_MM = 1e-7;
/** Points closer than this (mm) are one point; rings smaller than MIN_AREA (mm²) are dropped. */
const SAME_POINT_MM = 1e-9;
const MIN_AREA = 1e-9;

/** Signed shoelace area in (lateral, depth) axes. */
export function ringArea(ring: readonly PlanePoint[]): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    a += p.lateral * q.depth - q.lateral * p.depth;
  }
  return a / 2;
}

/** Even-odd point-in-ring test (points exactly on the boundary may go either way). */
export function pointInRing(p: PlanePoint, ring: readonly PlanePoint[]): boolean {
  const { lateral, depth } = p;
  let inside = false;
  let b = ring[ring.length - 1]!;
  let bDeeper = ring.length > 0 && b.depth > depth;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const aDeeper = a.depth > depth;
    if (aDeeper !== bDeeper) {
      const x = a.lateral + ((depth - a.depth) / (b.depth - a.depth)) * (b.lateral - a.lateral);
      if (lateral < x) inside = !inside;
    }
    b = a;
    bDeeper = aDeeper;
  }
  return inside;
}

/** The box round a polygon, a hair wider than it: most points asked about lie outside it. */
const boxes = new WeakMap<SlicePolygon, readonly [number, number, number, number]>();
function boxOf(poly: SlicePolygon): readonly [number, number, number, number] {
  let box = boxes.get(poly);
  if (!box) {
    let [l0, l1, d0, d1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const { lateral, depth } of poly.outer) {
      l0 = Math.min(l0, lateral);
      l1 = Math.max(l1, lateral);
      d0 = Math.min(d0, depth);
      d1 = Math.max(d1, depth);
    }
    boxes.set(poly, (box = [l0 - 1e-6, l1 + 1e-6, d0, d1]));
  }
  return box;
}

/** Inside the outer ring and in none of its holes. */
export function pointInPolygon(p: PlanePoint, poly: SlicePolygon): boolean {
  const box = boxOf(poly);
  if (p.lateral < box[0] || p.lateral > box[1] || p.depth < box[2] || p.depth > box[3]) return false;
  return pointInRing(p, poly.outer) && !poly.holes.some((h) => pointInRing(p, h));
}

/**
 * Which regions of a slice lie at points of one depth, for going over an
 * image row by row: each outline is walked once a row, not once a point. The
 * same answers as `pointInPolygon`.
 */
export function rowAt(regions: readonly SliceRegion[], depth: number): readonly { readonly region: SliceRegion; has(lateral: number): boolean }[] {
  const crossings = (ring: readonly PlanePoint[]): number[] => {
    const xs: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!;
      const b = ring[j]!;
      if (a.depth > depth !== b.depth > depth) xs.push(a.lateral + ((depth - a.depth) / (b.depth - a.depth)) * (b.lateral - a.lateral));
    }
    return xs;
  };
  const inside = (xs: readonly number[], lateral: number): boolean => {
    let odd = false;
    for (const x of xs) if (lateral < x) odd = !odd;
    return odd;
  };
  return regions.flatMap((region) => {
    const cuts = region.polygons.map((p) => ({ outer: crossings(p.outer), holes: p.holes.map(crossings) })).filter((c) => c.outer.length > 0);
    return cuts.length === 0 ? [] : [{ region, has: (lateral) => cuts.some((c) => inside(c.outer, lateral) && !c.holes.some((h) => inside(h, lateral))) }];
  });
}

/** The region drawn on top at `p` (the last in painting order that contains it), if any. */
export function pickRegion(slice: Slice, p: PlanePoint): SliceRegion | undefined {
  for (let i = slice.regions.length - 1; i >= 0; i--) {
    const r = slice.regions[i]!;
    if (r.polygons.some((poly) => pointInPolygon(p, poly))) return r;
  }
  return undefined;
}

/** Cut one closed mesh with the plane. */
export function sliceMesh(mesh: PartMesh, plane: ScanPlane, options: SliceOptions = {}): MeshSlice {
  const eps = options.epsMm ?? DEFAULT_EPS_MM;
  const pos = mesh.positions;
  const ix = mesh.indices;
  const n = Math.floor(pos.length / 3);
  const vtx = (i: number) => [pos[3 * i]!, pos[3 * i + 1]!, pos[3 * i + 2]!] as const;

  // Signed distance per vertex; below = strictly on the far side (beyond eps).
  const dist = new Float64Array(n);
  const below = new Uint8Array(n);
  const { origin: o, normal: nv } = plane;
  for (let i = 0; i < n; i++) {
    const d = (pos[3 * i]! - o[0]) * nv[0] + (pos[3 * i + 1]! - o[1]) * nv[1] + (pos[3 * i + 2]! - o[2]) * nv[2];
    dist[i] = d;
    below[i] = d < -eps ? 1 : 0;
  }

  // Crossing edges are graph nodes (keyed by vertex pair); each cut triangle is a graph edge.
  const nodeOf = new Map<number, number>();
  const nodePoint: PlanePoint[] = [];
  const nodeSegs: number[][] = [];
  const node = (a: number, b: number): number => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = lo * n + hi;
    let id = nodeOf.get(key);
    if (id === undefined) {
      const up = below[a] ? b : a;
      const dn = below[a] ? a : b;
      const du = dist[up]! <= eps ? 0 : dist[up]!; // within eps counts as on the plane
      const t = du / (du - dist[dn]!);
      const pu = vtx(up);
      const pd = vtx(dn);
      const p: [number, number, number] =
        du === 0 ? [pu[0], pu[1], pu[2]] : [pu[0] + t * (pd[0] - pu[0]), pu[1] + t * (pd[1] - pu[1]), pu[2] + t * (pd[2] - pu[2])];
      id = nodePoint.length;
      nodeOf.set(key, id);
      nodePoint.push(patientToPlane(p, plane));
      nodeSegs.push([]);
    }
    return id;
  };
  const segA: number[] = [];
  const segB: number[] = [];
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const a = ix[t]!;
    const b = ix[t + 1]!;
    const c = ix[t + 2]!;
    const ab = below[a] !== below[b];
    const bc = below[b] !== below[c];
    if (!ab && !bc) continue; // nearly all triangles lie on one side
    if (!(a >= 0 && a < n && b >= 0 && b < n && c >= 0 && c < n)) continue;
    // the plane crosses two of its three sides
    const from = ab ? node(a, b) : node(b, c);
    const to = ab && bc ? node(b, c) : node(c, a);
    const s = segA.length;
    segA.push(from);
    segB.push(to);
    nodeSegs[from]!.push(s);
    nodeSegs[to]!.push(s);
  }

  // Walk the segments into chains; a chain closes when it returns to its start node.
  const used = new Uint8Array(segA.length);
  const rings: PlanePoint[][] = [];
  let openChains = 0;
  for (let s0 = 0; s0 < segA.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const start = segA[s0]!;
    let cur = segB[s0]!;
    const chain = [start];
    let closed = false;
    for (;;) {
      if (cur === start) {
        closed = true;
        break;
      }
      chain.push(cur);
      const next = nodeSegs[cur]!.find((s) => !used[s]);
      if (next === undefined) break;
      used[next] = 1;
      cur = segA[next] === cur ? segB[next]! : segA[next]!;
    }
    if (!closed || nodeSegs[start]!.length !== 2) {
      openChains++;
      continue;
    }
    const ring = dedupe(chain.map((id) => nodePoint[id]!));
    if (ring.length >= 3 && Math.abs(ringArea(ring)) > MIN_AREA) rings.push(ring);
  }
  return { polygons: assemble(rings), openChains };
}

/** Drop consecutive (and wrap-around) repeated points. */
function dedupe(ring: PlanePoint[]): PlanePoint[] {
  const out: PlanePoint[] = [];
  for (const p of ring) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.lateral - q.lateral, p.depth - q.depth) > SAME_POINT_MM) out.push(p);
  }
  while (out.length > 1) {
    const a = out[0]!;
    const z = out[out.length - 1]!;
    if (Math.hypot(a.lateral - z.lateral, a.depth - z.depth) > SAME_POINT_MM) break;
    out.pop();
  }
  return out;
}

/** A point on the ring away from its corners (the midpoint of its longest side), for containment tests. */
function samplePoint(ring: readonly PlanePoint[]): PlanePoint {
  let best = 0;
  let len = -1;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(q.lateral - p.lateral, q.depth - p.depth);
    if (l > len) {
      len = l;
      best = i;
    }
  }
  const p = ring[best]!;
  const q = ring[(best + 1) % ring.length]!;
  return { lateral: (p.lateral + q.lateral) / 2, depth: (p.depth + q.depth) / 2 };
}

/**
 * Whether a ring lies in another one. Rings of a part made of several closed
 * pieces (the leaflets of a valve) may touch or overlap a little: those are
 * side by side, not a hole.
 */
function ringInside(ring: readonly PlanePoint[], other: readonly PlanePoint[]): boolean {
  if (!pointInRing(samplePoint(ring), other)) return false;
  const outside = ring.reduce((n, p) => n + (pointInRing(p, other) ? 0 : 1), 0);
  return outside <= ring.length / 10; // a hole may touch the outline
}

/** Nest rings into polygons by containment parity and orient them (outer CCW, holes CW). */
function assemble(rings: PlanePoint[][]): SlicePolygon[] {
  const area = rings.map((r) => Math.abs(ringArea(r)));
  const containers = rings.map((r, i) => {
    const out: number[] = [];
    rings.forEach((other, j) => {
      if (j !== i && area[j]! > area[i]! && ringInside(r, other)) out.push(j);
    });
    return out;
  });
  const oriented = (r: PlanePoint[], ccw: boolean) => (ringArea(r) > 0 === ccw ? r : [...r].reverse());
  const polyOf = new Map<number, SlicePolygon>();
  const polygons: SlicePolygon[] = [];
  rings.forEach((r, i) => {
    if (containers[i]!.length % 2 === 0) {
      const poly: SlicePolygon = { outer: oriented(r, true), holes: [] };
      polyOf.set(i, poly);
      polygons.push(poly);
    }
  });
  rings.forEach((r, i) => {
    const c = containers[i]!;
    if (c.length % 2 === 0) return;
    // the parent is the smallest container, which is an outer ring (one level up)
    const parent = c.reduce((a, b) => (area[b]! < area[a]! ? b : a));
    const poly = polyOf.get(parent);
    if (poly) poly.holes.push(oriented(r, false));
  });
  return polygons;
}

/** Slice a set of parts: one labelled region per cut part, in painting order. */
export function sliceParts(parts: readonly Part[], plane: ScanPlane, options: SliceOptions = {}): Slice {
  const byId = new Map(parts.map((p) => [p.id, p] as const));
  const warnings: string[] = [];
  const cut = new Map<string, SlicePolygon[]>();
  const order = drawOrder(parts);
  const { memo, steady, only } = options;
  for (const id of order) {
    const part = byId.get(id)!;
    let r = memo?.cuts.get(part.mesh);
    if (!r) {
      r = sliceMesh(part.mesh, plane, options);
      memo?.cuts.set(part.mesh, r);
    }
    if (r.openChains > 0) warnings.push(`${id}: mesh is open where the plane cuts it (${r.openChains} open chain${r.openChains > 1 ? 's' : ''} left out)`);
    if (r.polygons.length > 0) cut.set(id, r.polygons);
  }
  const isInsideOf = (p: Part, ancestor: string): boolean => {
    const seen = new Set<string>();
    for (let q = p.inside; q !== undefined && !seen.has(q); q = byId.get(q)?.inside) {
      if (q === ancestor) return true;
      seen.add(q);
    }
    return false;
  };
  const regions: SliceRegion[] = [];
  for (const id of order) {
    const polygons = cut.get(id);
    if (!polygons || (only && !only.has(id))) continue;
    const part = byId.get(id)!;
    // fluid runs on a little under what it lies against: all that is painted over it hides it
    const over = part.kind === 'fluid' ? order.slice(order.indexOf(id) + 1) : parts.filter((p) => isInsideOf(p, id)).map((p) => p.id);
    const covering = over.flatMap((o) => cut.get(o) ?? []);
    const last = steady ? memo?.anchors.get(id) : undefined;
    const shows = (q: PlanePoint) => polygons.some((p) => pointInPolygon(q, p)) && !covering.some((p) => pointInPolygon(q, p));
    const anchor = last && shows(last) ? last : labelAnchor(polygons, covering);
    memo?.anchors.set(id, anchor);
    regions.push({
      partId: id,
      label: part.label,
      colour: part.colour,
      kind: part.kind,
      polygons,
      anchor,
    });
  }
  return { plane, regions, warnings };
}

/** The ids of all parts the plane cut, in painting order, from the memo of a slice of them. */
export function cutOrder(parts: readonly Part[], { cuts }: SliceMemo): string[] {
  const shown = new Set(parts.filter((p) => cuts.get(p.mesh)!.polygons.length > 0).map((p) => p.id));
  return drawOrder(parts).filter((id) => shown.has(id));
}

/** Squared distance from p to segment ab. */
function segDist2(p: PlanePoint, a: PlanePoint, b: PlanePoint): number {
  const dx = b.lateral - a.lateral;
  const dy = b.depth - a.depth;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.lateral - a.lateral) * dx + (p.depth - a.depth) * dy) / l2));
  return (p.lateral - (a.lateral + t * dx)) ** 2 + (p.depth - (a.depth + t * dy)) ** 2;
}

/**
 * A label point: inside `polygons`, outside `covering` (parts drawn over this
 * one) where possible, as far from every boundary as a scan finds. Scans
 * horizontal and vertical lines and takes interval midpoints, so thin shapes
 * are found too.
 */
function labelAnchor(polygons: SlicePolygon[], covering: SlicePolygon[]): PlanePoint {
  const own = polygons.flatMap((p) => [p.outer, ...p.holes]);
  const cover = covering.flatMap((p) => [p.outer, ...p.holes]);
  let minL = Infinity, maxL = -Infinity, minD = Infinity, maxD = -Infinity;
  for (const p of polygons) {
    for (const q of p.outer) {
      minL = Math.min(minL, q.lateral);
      maxL = Math.max(maxL, q.lateral);
      minD = Math.min(minD, q.depth);
      maxD = Math.max(maxD, q.depth);
    }
  }
  const inOwn = (q: PlanePoint) => polygons.some((p) => pointInPolygon(q, p));
  const inCover = (q: PlanePoint) => covering.some((p) => pointInPolygon(q, p));
  /** The least squared distance to any ring; stops once it is no more than `enough`. */
  const clearance = (q: PlanePoint, rings: PlanePoint[][], enough: number) => {
    let d = Infinity;
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        d = Math.min(d, segDist2(q, r[i]!, r[(i + 1) % r.length]!));
        if (d <= enough) return d;
      }
    }
    return d;
  };
  const candidates: PlanePoint[] = [];
  const LINES = 24;
  const scan = (horizontal: boolean) => {
    const lo = horizontal ? minD : minL;
    const hi = horizontal ? maxD : maxL;
    for (let k = 1; k <= LINES; k++) {
      const c = lo + ((hi - lo) * (k - 0.5)) / LINES;
      const xs: number[] = [];
      for (const r of [...own, ...cover]) {
        for (let i = 0; i < r.length; i++) {
          const a = r[i]!;
          const b = r[(i + 1) % r.length]!;
          const ac = horizontal ? a.depth : a.lateral;
          const bc = horizontal ? b.depth : b.lateral;
          if (ac > c !== bc > c) {
            const ao = horizontal ? a.lateral : a.depth;
            const bo = horizontal ? b.lateral : b.depth;
            xs.push(ao + ((c - ac) / (bc - ac)) * (bo - ao));
          }
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i++) {
        const m = (xs[i]! + xs[i + 1]!) / 2;
        candidates.push(horizontal ? { lateral: m, depth: c } : { lateral: c, depth: m });
      }
    }
  };
  scan(true);
  scan(false);
  let best: PlanePoint | undefined;
  let bestScore = -Infinity;
  for (const useCover of [true, false]) {
    for (const q of candidates) {
      if (!inOwn(q) || (useCover && inCover(q))) continue;
      const free = clearance(q, own, bestScore);
      if (free <= bestScore) continue;
      const s = Math.min(free, useCover ? clearance(q, cover, bestScore) : Infinity);
      if (s > bestScore) {
        bestScore = s;
        best = q;
      }
    }
    if (best) return best;
  }
  return samplePoint(polygons[0]!.outer);
}
