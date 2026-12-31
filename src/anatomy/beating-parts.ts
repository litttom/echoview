/**
 * Parts of the rest heart that do more in a beat than follow the tissue round
 * them (plan step R2): valve leaflets swing on their hinges, and the papillary
 * muscles keep their bulk while the cavity narrows round them. Each is a
 * `StatePart` with the id of the rest part it stands in for.
 */
import { add, dot, heartState, scale, sub, withConditions, type HeartState, type Part, type PartMesh, type Vec3 } from '../core';
import { LV_FRAME, PAPILLARY_BETWEEN, PAPILLARY_R, PAPILLARY_T, VALVE_IDS, lvEndo, valvePositions, type ValveId } from './heart';
import { smoothstep } from './mesh';
import type { StatePart } from './model';
import { EJECTION_START, FILLING_START, tissueMotion } from './motion';

/**
 * How open the mitral and tricuspid valves are at a cardiac phase, 0..1. They
 * shut as the ventricles start to squeeze, open when these have relaxed,
 * drift half shut in mid-diastole and open again for the atrial kick.
 */
export function avOpening(cardiac: number): number {
  if (cardiac < FILLING_START) return 1 - smoothstep(0, 0.04, cardiac);
  return 0.9 * smoothstep(FILLING_START, 0.49, cardiac) - 0.35 * smoothstep(0.58, 0.7, cardiac) + 0.45 * smoothstep(0.78, 0.9, cardiac);
}

/** How open the aortic and pulmonary valves are: only while the ventricles eject. */
export function semilunarOpening(cardiac: number): number {
  return smoothstep(EJECTION_START, 0.08, cardiac) * (1 - smoothstep(0.31, 0.355, cardiac));
}

const openingAt = (id: ValveId, cardiac: number): number => (id === 'aortic-valve' || id === 'pulmonary-valve' ? semilunarOpening : avOpening)(cardiac);

/** Room left between a papillary muscle and the endocardium, mm; it shortens and thickens by these shares when the LV shortens as normal. */
const PAPILLARY_GAP = 0.4;
const PAPILLARY_SHORTER = 0.12;
/** Where they meet they press into each other a little, so that they touch along their length. */
const PAPILLARY_PRESS = 1.2;
/** Sine of half the angle between the two muscles: how thick they can be, side by side in a cavity, before one meets the other. */
const PAPILLARY_APART = Math.sin(PAPILLARY_BETWEEN / 2);

/**
 * A papillary muscle's mesh in rest-tissue coordinates such that `tissueMotion`
 * carries it to a muscle of the same bulk, lying against the moved wall.
 */
function papillary(state: HeartState, rest: PartMesh): PartMesh {
  const motion = tissueMotion(state);
  const { origin, axis, u, v } = LV_FRAME;
  const p = rest.positions;
  let c: Vec3 = [0, 0, 0];
  for (let i = 0; i < p.length; i += 3) c = add(c, [p[i]!, p[i + 1]!, p[i + 2]!]);
  c = scale(c, 3 / p.length);
  const q = sub(c, origin);
  const th = Math.atan2(dot(q, v), dot(q, u));
  const out = add(scale(u, Math.cos(th)), scale(v, Math.sin(th)));
  const wall = add(origin, add(scale(axis, PAPILLARY_T), scale(out, lvEndo(PAPILLARY_T, th))));
  const wallTo = sub(motion.toMoved(wall), origin);
  // a wider cavity curves in more along the muscle, so it keeps a little further off
  const still = lvEndo(PAPILLARY_T, th) - dot(q, out) + 5.2 * Math.max(0, dot(wallTo, out) / lvEndo(PAPILLARY_T, th) - 1);
  // how far the wall came in decides how much of the muscle's own shortening it shows
  const squeezed = Math.min(1, Math.max(0, (lvEndo(PAPILLARY_T, th) - dot(wallTo, out)) / 7));
  const long = 1 - PAPILLARY_SHORTER * squeezed;
  // in a cavity that empties they meet in the middle, and give way where they touch
  const room = (dot(wallTo, out) - PAPILLARY_GAP) * (PAPILLARY_APART / (1 + PAPILLARY_APART)) * PAPILLARY_PRESS;
  const wide = Math.min(1 / Math.sqrt(long), room / PAPILLARY_R);
  const gap = Math.min(still, wide * PAPILLARY_R + PAPILLARY_GAP + (1 - squeezed) * (still - PAPILLARY_R - PAPILLARY_GAP));
  const centre = add(origin, add(scale(axis, dot(wallTo, axis)), scale(out, Math.max(0, dot(wallTo, out) - gap))));
  const positions = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const d = sub([p[i]!, p[i + 1]!, p[i + 2]!], c);
    const t = dot(d, axis);
    const across = sub(d, scale(axis, t));
    positions.set(motion.toRest(add(centre, add(scale(axis, t * long), scale(across, wide)))), i);
  }
  return { positions, indices: rest.indices };
}

/** `avLeaflet` lays a leaflet out in ribs from hinge to free edge and back along its other face: vertices to a rib. */
const RIB = 14;

/**
 * An AV valve's vertices, in rest-tissue coordinates, for a ventricle larger
 * than normal. The tissue round a valve stretches with its ventricle, but a
 * leaflet does not grow: hanging open it keeps its own length and thickness
 * from the hinge on, else it reaches across the wide cavity and reads as a
 * narrowed valve. Shut, it still spans the ring, which has widened.
 */
function unstretched(positions: PartMesh['positions'], opening: number, grown: ReturnType<typeof tissueMotion>): PartMesh['positions'] {
  const own = Math.min(1, 2 * opening);
  if (own === 0) return positions;
  const out = new Float32Array(positions.length);
  const at = (i: number): Vec3 => [positions[3 * i]!, positions[3 * i + 1]!, positions[3 * i + 2]!];
  for (let rib = 0; rib < positions.length / 3; rib += RIB) {
    // the middle of the leaflet's thickness at its hinge
    const hinge = scale(add(at(rib), at(rib + RIB - 1)), 0.5);
    const held = grown.toMoved(hinge);
    for (let i = rib; i < rib + RIB; i++) {
      const stretched = grown.toMoved(at(i));
      const kept = add(held, sub(at(i), hinge));
      out.set(grown.toRest(add(stretched, scale(sub(kept, stretched), own))), 3 * i);
    }
  }
  return out;
}

/** The parts of `rest` that hinge or keep their own shape, as state parts in their own places. */
export function beatingParts(rest: readonly Part[]): StatePart[] {
  // a valve is shut, or open alike, for many phases of the beat
  const swung = new Map<string, PartMesh['positions']>();
  const leaflets = (id: ValveId, { cardiac, conditions: { lv, rv } }: HeartState): PartMesh['positions'] => {
    const opening = openingAt(id, cardiac);
    const larger = id.startsWith('mitral-') ? lv.size > 1 : id === 'tricuspid-valve' && rv.size > 1;
    const make = (): PartMesh['positions'] => {
      const p = valvePositions(id, opening);
      return larger ? unstretched(p, opening, tissueMotion(heartState({ conditions: withConditions({ lv: { size: lv.size }, rv: { size: rv.size } }) }))) : p;
    };
    if (opening !== 0 && opening !== 1) return make();
    const key = `${id} ${opening} ${larger && opening ? `${lv.size} ${rv.size}` : ''}`;
    let p = swung.get(key);
    if (!p) swung.set(key, (p = make()));
    return p;
  };
  const meshOf = (id: string): ((state: HeartState, mesh: PartMesh) => PartMesh) | undefined =>
    id.startsWith('papillary-') ? papillary
    : (VALVE_IDS as readonly string[]).includes(id) ? (state, mesh) => ({ positions: leaflets(id as ValveId, state), indices: mesh.indices })
    : undefined;
  return rest.flatMap((part) => {
    const mesh = meshOf(part.id);
    return mesh ? [{ ...part, paintAfter: part.id, follows: ['cardiac'] as const, presentIn: () => true, mesh: (state: HeartState) => mesh(state, part.mesh) }] : [];
  });
}
