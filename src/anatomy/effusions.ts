/**
 * Fluid round the heart and beside the lungs (plan step P2), in rest-tissue
 * coordinates (`StatePart` in `model.ts`): the pericardium pushed out by the
 * fluid inside it, that fluid, and the pleural fluid of each side.
 *
 * As everywhere in the model, painting order decides who gives way where
 * parts overlap (see `heart.ts`): fluid is painted over the lung it pushes
 * aside and under the heart and vessels, which it can never cover.
 */
import { add, cross, dot, normalize, scale, sub, type HeartState, type Part, type PartMesh, type Vec3 } from '../core';
import { AORTA_CENTRELINE, LV_AXIS, PERICARDIUM_CENTRE, SEPTAL } from './heart';
import { smoothstep } from './mesh';

/** The most fluid there is room for, mm: more would reach the descending aorta, or fill the chest behind the lung. */
export const MOST_FLUID_MM = Object.freeze({ posterior: 25, anterior: 20, pleural: 35 });

const vertex = (m: PartMesh, i: number): Vec3 => [m.positions[3 * i]!, m.positions[3 * i + 1]!, m.positions[3 * i + 2]!];
const vertices = (m: PartMesh): Vec3[] => Array.from({ length: m.positions.length / 3 }, (_, i) => vertex(m, i));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const partOf = (rest: readonly Part[], id: string): Part => {
  const p = rest.find((x) => x.id === id);
  if (!p) throw new Error(`fluid needs the part ${id}`);
  return p;
};
const atMost = (path: string, mm: number, most: number): void => {
  if (mm > most) throw new Error(`heart condition ${path}: there is room for ${most} mm at most, got ${mm}`);
};
/** Keeps the last result: the shape is the same at every phase of a beat. */
const keep = <T>(make: (rest: readonly Part[], ...mm: readonly number[]) => T) => {
  let last: { rest: readonly Part[]; key: string; value: T } | undefined;
  return (rest: readonly Part[], ...mm: readonly number[]): T => {
    const key = mm.join();
    if (last?.rest !== rest || last.key !== key) last = { rest, key, value: make(rest, ...mm) };
    return last.value;
  };
};

interface Hit {
  readonly r: number;
  /** Cosine of the angle between the ray and the surface's normal. */
  readonly cos: number;
}
/** Belts of equal width in latitude round a point, so a ray meets only the triangles of its own. */
const BELTS = 36;
const beltOf = (latitude: number): number => Math.min(BELTS - 1, Math.max(0, Math.floor((latitude / Math.PI + 0.5) * BELTS)));
const latitudeOf = (z: number): number => Math.asin(Math.min(1, Math.max(-1, z)));

/** Where rays from one point meet a mesh. `level`: only horizontal rays are asked for, so only triangles at that height count. */
function rays(from: Vec3, m: PartMesh, level = false): (d: Vec3) => { readonly first: Hit | undefined; readonly last: Hit | undefined } {
  const tris: { a: Vec3; e1: Vec3; e2: Vec3 }[] = [];
  // the cone round each triangle (axis, cosine of its half angle), to pass over nearly all of them quickly
  const cones: number[] = [];
  const belts: number[][] = Array.from({ length: BELTS }, () => []);
  const { positions: p, indices: ix } = m;
  for (let t = 0; t < ix.length; t += 3) {
    if (level) {
      const z0 = p[3 * ix[t]! + 2]!;
      const z1 = p[3 * ix[t + 1]! + 2]!;
      const z2 = p[3 * ix[t + 2]! + 2]!;
      if ((z0 > from[2] && z1 > from[2] && z2 > from[2]) || (z0 < from[2] && z1 < from[2] && z2 < from[2])) continue;
    }
    const a = sub(vertex(m, ix[t]!), from);
    const b = sub(vertex(m, ix[t + 1]!), from);
    const c = sub(vertex(m, ix[t + 2]!), from);
    const centre = scale(add(add(a, b), c), 1 / 3);
    const far = Math.hypot(...centre) || 1e-9;
    const size = Math.max(Math.hypot(...sub(a, centre)), Math.hypot(...sub(b, centre)), Math.hypot(...sub(c, centre)));
    const cos = size >= far ? -1 : Math.sqrt(1 - (size / far) ** 2) - 1e-6;
    // its cone reaches this far to either side of its axis in latitude; a little more, for rounding
    const half = Math.acos(Math.max(-1, cos)) + 1e-6;
    const middle = latitudeOf(centre[2] / far);
    for (let k = beltOf(middle - half); k <= beltOf(middle + half); k++) belts[k]!.push(tris.length);
    tris.push({ a, e1: sub(b, a), e2: sub(c, a) });
    cones.push(centre[0] / far, centre[1] / far, centre[2] / far, cos);
  }
  const cone = Float64Array.from(cones);
  return (d) => {
    const [dx, dy, dz] = d;
    let first: Hit | undefined;
    let last: Hit | undefined;
    for (const i of belts[beltOf(latitudeOf(dz))]!) {
      if (cone[4 * i]! * dx + cone[4 * i + 1]! * dy + cone[4 * i + 2]! * dz < cone[4 * i + 3]!) continue;
      const { a, e1, e2 } = tris[i]!;
      const h = cross(d, e2);
      const det = dot(e1, h);
      if (Math.abs(det) < 1e-12) continue;
      const u = -dot(a, h) / det;
      const q = cross(scale(a, -1), e1);
      const v = dot(d, q) / det;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const r = dot(e2, q) / det;
      if (r <= 0) continue;
      const hit = { r, cos: Math.abs(dot(normalize(cross(e1, e2)), d)) };
      if (!first || r < first.r) first = hit;
      if (!last || r > last.r) last = hit;
    }
    return { first, last };
  };
}

/** Distance from a point to the descending aorta's centre line, and its outer radius there, mm. */
const DESCENDING = AORTA_CENTRELINE.slice(7);
const DESCENDING_R = 13.5;
function toDescendingAorta(p: Vec3): number {
  let best = Infinity;
  for (let i = 0; i + 1 < DESCENDING.length; i++) {
    const a = DESCENDING[i]!;
    const ab = sub(DESCENDING[i + 1]!, a);
    const k = Math.min(1, Math.max(0, dot(sub(p, a), ab) / dot(ab, ab)));
    best = Math.min(best, Math.hypot(...sub(p, add(a, scale(ab, k)))));
  }
  return best;
}

// ---------------------------------------------------------------------------
// The pericardium and the fluid in it: star-shaped round the pericardium's own centre.

/** The heart the fluid lies against. */
const HEART = ['lv-wall', 'rv-wall', 'la-wall', 'ra-wall', 'rvot-wall'];
const SAC_MM = 2;
/** The fluid runs on this far under the heart's surface, so no hairline shows between them, mm. */
const UNDER_MM = 1;
/** Tissue left between the pericardium and the skin, the breastbone or the aorta, mm. */
const SKIN_MM = 6;
const CLEAR_MM = 1.5;
/** Rounds of evening out the sac. */
const SMOOTHING = 2;
/** Half the breastbone's width and the depth of its back (`heart.ts`), mm. */
const BONE = { halfX: 15, y: 17.5, top: 176 };

/** How much of the depth is left in direction `d`: all round the ventricles, none at the great vessels. */
const roundVentricles = (d: Vec3): number => {
  const fromApex = (Math.acos(Math.min(1, Math.max(-1, dot(d, LV_AXIS)))) * 180) / Math.PI;
  return 1 - smoothstep(80, 165, fromApex);
};
/** 0 behind the heart (left and posterior), 1 in front of it (the right ventricle's side). */
const inFront = (d: Vec3): number => {
  const across = sub(d, scale(LV_AXIS, dot(d, LV_AXIS)));
  const l = Math.hypot(...across);
  return l < 1e-6 ? 0.5 : mix(0.5, smoothstep(-0.5, 0.5, dot(across, SEPTAL) / l), smoothstep(0, 0.4, l));
};

interface Sac {
  readonly pericardium: PartMesh;
  readonly fluid: PartMesh;
}

const sac = keep((rest, posterior = 0, anterior = 0): Sac => {
  atMost('pericardialFluid.posteriorMm', posterior, MOST_FLUID_MM.posterior);
  atMost('pericardialFluid.anteriorMm', anterior, MOST_FLUID_MM.anterior);
  const c = PERICARDIUM_CENTRE;
  const before = partOf(rest, 'pericardium').mesh;
  // its mesh is an outer surface followed by the same surface further in (`hollowStar`)
  const n = before.positions.length / 6;
  const outerFaces: number[] = [];
  for (let t = 0; t < before.indices.length; t += 3) {
    const tri = [before.indices[t]!, before.indices[t + 1]!, before.indices[t + 2]!];
    if (tri.every((i) => i < n)) outerFaces.push(...tri);
  }
  const beside: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < outerFaces.length; t += 3) for (let k = 0; k < 3; k++) beside[outerFaces[t + k]!]!.add(outerFaces[t + ((k + 1) % 3)]!).add(outerFaces[t + ((k + 2) % 3)]!);

  const dirs = Array.from({ length: n }, (_, i) => normalize(sub(vertex(before, i), c)));
  const depthAt = (d: Vec3): number => mix(posterior, anterior, inFront(d)) * roundVentricles(d);

  const heart = HEART.map((id) => partOf(rest, id).mesh);
  // [x, y, z, squared distance, squared depth] of each point of the heart's surface, about the centre
  // and how far out its depth reaches; the furthest first, so the search below can stop early
  const reaching = heart
    .flatMap(vertices)
    .map((p) => {
      const v = sub(p, c);
      const l2 = dot(v, v);
      const mm = depthAt(scale(v, 1 / Math.sqrt(l2)));
      return { ball: [...v, l2, mm * mm], mm, out: Math.sqrt(l2) + mm + 1e-6 };
    })
    .filter((b) => b.mm > 0)
    .sort((a, b) => b.out - a.out);
  const balls = Float64Array.from(reaching.flatMap((b) => b.ball));
  const toHeart = heart.map((m) => rays(c, m));
  const surface = dirs.map((d) => Math.max(20, ...toHeart.map((ray) => ray(d).last?.r ?? 0)));
  const toSkin = rays(c, partOf(rest, 'chest').mesh);

  /** Where the pericardium's inner surface was, and where the fluid wants it: `depthAt` from the nearest heart. */
  const was = dirs.map((_, i) => Math.hypot(...sub(vertex(before, i), c)) - SAC_MM);
  const wanted = dirs.map((d, i) => {
    const mm = depthAt(d);
    if (mm <= 0) return was[i]!;
    let r = surface[i]! + mm;
    for (let b = 0; b < balls.length && reaching[b / 5]!.out > r; b += 5) {
      const along = balls[b]! * d[0] + balls[b + 1]! * d[1] + balls[b + 2]! * d[2];
      const off2 = balls[b + 3]! - along * along;
      if (along > 0 && off2 < balls[b + 4]!) r = Math.max(r, along + Math.sqrt(balls[b + 4]! - off2));
    }
    // a little fluid only starts to fill the sac; from 1 cm its depth alone sets the sac's place
    return mix(was[i]!, r, smoothstep(0, 10, mm));
  });
  const blocked = (p: Vec3): boolean =>
    (Math.abs(p[0]) < BONE.halfX + CLEAR_MM + 3 && p[1] < BONE.y + CLEAR_MM && p[2] < BONE.top) || (p[1] > 125 && toDescendingAorta(p) < DESCENDING_R + CLEAR_MM);
  /** As far as there is room: the skin, the breastbone and the descending aorta stay clear. */
  const inRoom = (r: number, i: number): number => {
    const d = dirs[i]!;
    const skin = toSkin(d).first;
    let x = skin ? Math.min(r, Math.max(was[i]!, skin.r - (SKIN_MM + SAC_MM) / Math.max(0.3, skin.cos))) : r;
    while (x > was[i]! && blocked(add(c, scale(d, x + SAC_MM)))) x -= 0.25;
    return x;
  };
  let inner = wanted;
  for (let pass = 0; pass < SMOOTHING; pass++) {
    const r = inner;
    inner = r.map((x, i) => mix(x, [...beside[i]!].reduce((sum, j) => sum + r[j]!, 0) / beside[i]!.size, 0.5));
  }
  const roomy = inner.map((r, i) => (depthAt(dirs[i]!) <= 0 ? was[i]! : inRoom(r, i)));
  // and no sharp dent where it had to stop short
  inner = roomy.map((r, i) => Math.min(r, mix(r, [...beside[i]!].reduce((sum, j) => sum + roomy[j]!, 0) / beside[i]!.size, 0.5)));

  // the fluid: from just under the heart's surface to the pericardium, thinning to nothing at the great vessels
  const under = surface.map((r, i) => Math.min(r, ...[...beside[i]!].map((j) => surface[j]!)) - UNDER_MM);
  const fills = dirs.map((d) => smoothstep(0, 5, depthAt(d)));

  const at = (rs: readonly number[]): number[] => rs.flatMap((r, i) => add(c, scale(dirs[i]!, r)));
  const inward: number[] = [];
  for (let t = 0; t < outerFaces.length; t += 3) inward.push(n + outerFaces[t]!, n + outerFaces[t + 2]!, n + outerFaces[t + 1]!);
  const shell = (outer: readonly number[], within: readonly number[]): Float32Array => Float32Array.from([...at(outer), ...at(within)]);
  return {
    pericardium: { positions: shell(inner.map((r) => r + SAC_MM), inner), indices: before.indices },
    fluid: { positions: shell(inner.map((r, i) => mix(under[i]!, r, fills[i]!)), under), indices: Uint32Array.from([...outerFaces, ...inward]) },
  };
});

const sacIn = (s: HeartState, rest: readonly Part[]): Sac => sac(rest, s.conditions.pericardialFluid.posteriorMm, s.conditions.pericardialFluid.anteriorMm);
export const pericardiumWithFluid = (s: HeartState, rest: readonly Part[]): PartMesh => sacIn(s, rest).pericardium;
export const pericardialFluid = (s: HeartState, rest: readonly Part[]): PartMesh => sacIn(s, rest).fluid;

// ---------------------------------------------------------------------------
// Pleural fluid: a layer inside the pleura, from beside the heart round the back
// of the lung. At each height z it is a band seen from an axis in the lung.

interface Side {
  readonly lung: Lung;
  /** +1 = left, −1 = right: x is mirrored by it, so "medial" is towards smaller x on both sides. */
  readonly sign: 1 | -1;
  /** The axis the band is drawn round, |x| and y, inside the lung at every depth. */
  readonly axis: readonly [number, number];
  /** How far towards the middle the pleura reaches behind the heart, |x| (it may cross to the other sign). */
  readonly medial: number;
  /** How far the pleura reaches past the lung's edge towards the heart, mm. */
  readonly pastLung: number;
  /** Where the layer starts round the front of the lung and where it has its full depth, degrees from straight forward. */
  readonly front: readonly [number, number];
  /** Lower and upper end. */
  readonly z: readonly [number, number];
}
// The layer reaches round the front edge of the lung, and the base of the lung floats up on it: from the apex (left)
// and from below the ribs (right) the fluid would otherwise lie in the lung's shadow.
const LEFT: Side = { lung: 'lung-left', sign: 1, axis: [98, 140], medial: 8, pastLung: 6, front: [0, 14], z: [2, 130] };
const RIGHT: Side = { lung: 'lung-right', sign: -1, axis: [96, 140], medial: 24, pastLung: 14, front: [0, 14], z: [-20, 130] };

/** Tissue between the pleura and the skin at the back, mm. */
const BACK_WALL_MM = 13;
/** Between the pleura and the pericardium or the aorta, mm. */
const MEDIASTINUM_MM = 1;
const LEVELS = 30;
/** Points of the band in each of its three stretches: beside the heart, the recess behind it, and the back. */
const STRETCHES = [19, 8, 12] as const;

/** The base of each lung: its lowest point at rest, how far up it is lifted, and where the lung keeps its shape (z). */
const LUNG_BASE = {
  'lung-left': { low: -10, lifted: 40, keeps: 65 },
  'lung-right': { low: -30, lifted: 40, keeps: 65 },
} as const;
type Lung = keyof typeof LUNG_BASE;
/** How far the base has floated up at this depth of fluid, 0–1. */
const afloat = (mm: number): number => smoothstep(0, 20, mm);

/** A lung with its base lifted by fluid; the same vertices in every state. */
const liftedLung = (id: Lung) => keep((rest, mm = 0): PartMesh => {
  const { positions, indices } = partOf(rest, id).mesh;
  const { low, lifted, keeps } = LUNG_BASE[id];
  const out = Float32Array.from(positions);
  for (let i = 2; i < out.length; i += 3) {
    const z = out[i]!;
    if (z < keeps) out[i] = mix(z, mix(lifted, keeps, (z - low) / (keeps - low)), afloat(mm));
  }
  return { positions: out, indices };
});

const pleural = (side: Side) =>
  keep((rest, mm = 0, posterior = 0, anterior = 0): PartMesh => {
    const { sign, axis, medial, pastLung, front, z: [zLow, zHigh] } = side;
    const chest = partOf(rest, 'chest').mesh;
    const lung = partOf(rest, side.lung).mesh;
    const pericardium = posterior > 0 || anterior > 0 ? sac(rest, posterior, anterior).pericardium : partOf(rest, 'pericardium').mesh;
    const outerPericardium: PartMesh = { positions: pericardium.positions, indices: Array.from(pericardium.indices).filter((_, i, all) => all[i - (i % 3)]! < pericardium.positions.length / 6) };
    const positions: number[] = [];
    const ring = STRETCHES.reduce((a, b) => a + b, 0) + 1;

    for (let i = 0; i <= LEVELS; i++) {
      const z = mix(zLow, zHigh, i / LEVELS);
      const from: Vec3 = [sign * axis[0], axis[1], z];
      const [toLung, toSac, toSkin] = [rays(from, lung, true), rays(from, outerPericardium, true), rays(from, chest, true)];
      const level = mm * smoothstep(zLow, zLow + 28, z) * (1 - smoothstep(zHigh - 45, zHigh, z));
      // angles from the front (0) by the middle (90°) to the back (180°)
      const dir = (a: number): Vec3 => [-sign * Math.sin(a), -Math.cos(a), 0];
      const deg = Math.PI / 180;
      // the beam that just clears the back of the descending aorta (left side only)
      const aorta = (() => {
        for (let k = 0; k + 1 < DESCENDING.length; k++) {
          const [a, b] = [DESCENDING[k]!, DESCENDING[k + 1]!];
          if (z <= a[2] && z >= b[2]) return [mix(a[0], b[0], (a[2] - z) / (a[2] - b[2])), mix(a[1], b[1], (a[2] - z) / (a[2] - b[2]))] as const;
        }
        return DESCENDING[0]!;
      })();
      const [ax, ay] = [axis[0] - sign * aorta[0], aorta[1] - axis[1]];
      const behindAorta = sign > 0 ? Math.PI / 2 + Math.atan2(ay, ax) + Math.asin((DESCENDING_R + 2.5) / Math.hypot(ax, ay)) : 100 * deg;
      // the back of the recess: `level` behind the aorta, or as far as the chest wall lets it
      const recessY = (sign > 0 ? aorta[1] + DESCENDING_R : 168) + Math.max(level, 4);
      const recessEnd = Math.PI / 2 + Math.atan2(recessY - axis[1], axis[0] - medial);
      const knots = [front[0] * deg, behindAorta, Math.max(behindAorta + 0.02, recessEnd), 262 * deg];
      const angles = [
        ...STRETCHES.flatMap((n, s) => Array.from({ length: n }, (_, k) => mix(knots[s]!, knots[s + 1]!, k / n))),
        knots[3]!,
      ];
      const pleura = angles.map((a, k) => {
        const d = dir(a);
        const lungR = toLung(d).last?.r ?? 0;
        const wall = toSkin(d).first;
        const room = wall ? wall.r - BACK_WALL_MM / Math.max(0.3, wall.cos) : Infinity;
        const recess = k >= STRETCHES[0] && k <= STRETCHES[0] + STRETCHES[1];
        let r = lungR;
        if (recess) r = (axis[0] - medial) / Math.max(0.2, Math.sin(a));
        else if (k < STRETCHES[0]) r += pastLung * smoothstep(28, 60, a / deg);
        // behind: level with the recess as far as the back of the lung
        else if (a < Math.PI - 0.05) r = Math.max(r, (recessY - axis[1]) / -Math.cos(a));
        r = Math.min(r, room);
        if (!recess) {
          const heart = toSac(d).first;
          if (heart && k < STRETCHES[0]) r = Math.min(r, heart.r - MEDIASTINUM_MM / Math.max(0.3, heart.cos));
          if (sign > 0 && k < STRETCHES[0]) {
            const across = Math.abs(-ax * Math.cos(a) - ay * Math.sin(a));
            const reach = DESCENDING_R + 2.5;
            if (across < reach && a > 60 * deg) r = Math.min(r, ax * Math.sin(a) - ay * Math.cos(a) - Math.sqrt(reach * reach - across * across));
          }
        }
        return Math.max(4, r);
      });
      const share = angles.map((a) => smoothstep(...front, a / deg) * (1 - smoothstep(225, 262, a / deg)));
      const outer = angles.map((a, k) => ({ x: pleura[k]! * Math.sin(a), y: -pleura[k]! * Math.cos(a), mm: level * share[k]! }));
      const lungEdge = angles.map((a, k) => {
        // beside the heart the layer lies against the pleura; from the recess on it also fills what the lung never reached
        const lungR = Math.min(pleura[k]!, toLung(dir(a)).last?.r ?? 0);
        const filled = smoothstep(55 * deg, knots[1]!, a) * smoothstep(0, 6, level);
        let r = mix(pleura[k]!, lungR, filled) - level * share[k]!;
        for (const q of outer) {
          const along = q.x * Math.sin(a) - q.y * Math.cos(a);
          const off2 = q.x * q.x + q.y * q.y - along * along;
          if (along > 0 && off2 < q.mm * q.mm) r = Math.min(r, along - Math.sqrt(q.mm * q.mm - off2));
        }
        // where the base of the lung was, there is fluid right through
        const { lifted, keeps } = LUNG_BASE[side.lung];
        const pool = afloat(mm) * smoothstep(zLow, zLow + 12, z) * (1 - smoothstep(lifted - 5, keeps - 10, z));
        return Math.min(pleura[k]!, Math.max(3, mix(r, 3, pool)));
      });
      const point = (a: number, r: number): Vec3 => add(from, scale(dir(a), r));
      positions.push(...angles.flatMap((a, k) => point(a, pleura[k]!)), ...angles.flatMap((a, k) => point(a, lungEdge[k]!)));
    }

    // a tube of rings, each the pleura's side and the lung's side of the band
    const indices: number[] = [];
    const tri = (a: number, b: number, c: number): void => void (sign > 0 ? indices.push(a, c, b) : indices.push(a, b, c));
    const quad = (a: number, b: number, c: number, d: number): void => {
      tri(a, b, c);
      tri(a, c, d);
    };
    const id = (level: number, inner: 0 | 1, k: number): number => (2 * level + inner) * ring + k;
    for (let i = 0; i < LEVELS; i++) {
      for (let k = 0; k + 1 < ring; k++) {
        quad(id(i, 0, k), id(i, 0, k + 1), id(i + 1, 0, k + 1), id(i + 1, 0, k));
        quad(id(i, 1, k + 1), id(i, 1, k), id(i + 1, 1, k), id(i + 1, 1, k + 1));
      }
      quad(id(i, 1, 0), id(i, 0, 0), id(i + 1, 0, 0), id(i + 1, 1, 0));
      quad(id(i, 0, ring - 1), id(i, 1, ring - 1), id(i + 1, 1, ring - 1), id(i + 1, 0, ring - 1));
    }
    for (let k = 0; k + 1 < ring; k++) {
      quad(id(0, 0, k + 1), id(0, 0, k), id(0, 1, k), id(0, 1, k + 1));
      quad(id(LEVELS, 0, k), id(LEVELS, 0, k + 1), id(LEVELS, 1, k + 1), id(LEVELS, 1, k));
    }
    return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
  });

const liftedLeft = liftedLung('lung-left');
const liftedRight = liftedLung('lung-right');
export const leftLungWithFluid = (s: HeartState, rest: readonly Part[]): PartMesh => {
  atMost('pleuralFluid.leftMm', s.conditions.pleuralFluid.leftMm, MOST_FLUID_MM.pleural);
  return liftedLeft(rest, s.conditions.pleuralFluid.leftMm);
};
export const rightLungWithFluid = (s: HeartState, rest: readonly Part[]): PartMesh => {
  atMost('pleuralFluid.rightMm', s.conditions.pleuralFluid.rightMm, MOST_FLUID_MM.pleural);
  return liftedRight(rest, s.conditions.pleuralFluid.rightMm);
};

const pleuralLeft = pleural(LEFT);
const pleuralRight = pleural(RIGHT);
export const pleuralFluidLeft = (s: HeartState, rest: readonly Part[]): PartMesh => {
  const { pleuralFluid: p, pericardialFluid: q } = s.conditions;
  atMost('pleuralFluid.leftMm', p.leftMm, MOST_FLUID_MM.pleural);
  return pleuralLeft(rest, p.leftMm, q.posteriorMm, q.anteriorMm);
};
export const pleuralFluidRight = (s: HeartState, rest: readonly Part[]): PartMesh => {
  const { pleuralFluid: p, pericardialFluid: q } = s.conditions;
  atMost('pleuralFluid.rightMm', p.rightMm, MOST_FLUID_MM.pleural);
  return pleuralRight(rest, p.rightMm, q.posteriorMm, q.anteriorMm);
};
