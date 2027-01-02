/**
 * The heart as a function of its state (plan step K1, v2 §4 decisions 1-3):
 * the rest parts of `buildHeartModel`, moved by `tissueMotion`. Part ids,
 * order, colours and triangles are the same in every state; only vertices
 * move, so vertex i of a moved mesh is vertex i of the rest mesh.
 *
 * Whoever needs moving parts makes one model and keeps it: it holds the
 * meshes of the phases it has built. In the app that is the slice worker
 * (`src/slice`), for the echo image and the 3D scene alike.
 */
import { changedConditions, conditionsKey, isRest, type Clock, type ConditionPath, type Conditions, type HeartState, type Part, type PartMesh, type Vec3 } from '../core';
import { beatingParts } from './beating-parts';
import { leftLungWithFluid, rightLungWithFluid, pericardialFluid, pericardiumWithFluid, pleuralFluidLeft, pleuralFluidRight } from './effusions';
import { buildHeartModel } from './heart';
import { tissueMotion, type RestPoint, type TissueMotion } from './motion';

/**
 * A part with a mesh of its own in some states. With a new id it exists only
 * in those states (an effusion). With the id of a part of the rest heart it
 * takes that part's place, vertex for vertex (a leaflet that hinges, a
 * pericardium pushed out by fluid). The rest state always shows the rest heart.
 */
export interface StatePart extends Omit<Part, 'mesh'> {
  readonly presentIn: (c: Conditions) => boolean;
  /** Painted right after this part of the rest heart. */
  readonly paintAfter: string;
  /** Clocks its own `mesh` depends on; the tissue round it moves it on top of that, unless it is context that stays still. */
  readonly follows: readonly Clock[];
  /**
   * Its mesh for a state, in rest-tissue coordinates (`tissueMotion` then
   * carries it along). Of the state's clocks, use only those in `follows`.
   * Missing = declared but not modelled yet.
   */
  readonly mesh?: (state: HeartState, rest: readonly Part[]) => PartMesh;
}

const inSac = (c: Conditions): boolean => c.pericardialFluid.posteriorMm > 0 || c.pericardialFluid.anteriorMm > 0;
const fluid = (id: string, label: string, paintAfter: string, presentIn: StatePart['presentIn'], mesh: NonNullable<StatePart['mesh']>): StatePart =>
  Object.freeze({ id, label, colour: '#5b7f8c', kind: 'fluid', inside: 'chest', paintAfter, follows: [], presentIn, mesh });

/** Parts of the rest heart that take another shape in some states: the pericardium, pushed out by fluid, and the lungs, whose bases float up on it. */
export const RESHAPED_PARTS: readonly StatePart[] = Object.freeze([
  Object.freeze({ id: 'pericardium', label: 'Pericardium', colour: '#f2dc9b', kind: 'tissue', inside: 'chest', paintAfter: 'liver', follows: [], presentIn: inSac, mesh: pericardiumWithFluid } as const),
  Object.freeze({ id: 'lung-left', label: 'Left lung', colour: '#d9a7a9', kind: 'tissue', inside: 'chest', paintAfter: 'lung-right', follows: [], presentIn: (c: Conditions) => c.pleuralFluid.leftMm > 0, mesh: leftLungWithFluid } as const),
  Object.freeze({ id: 'lung-right', label: 'Right lung', colour: '#d9a7a9', kind: 'tissue', inside: 'chest', paintAfter: 'chest', follows: [], presentIn: (c: Conditions) => c.pleuralFluid.rightMm > 0, mesh: rightLungWithFluid } as const),
]);

/** The parts that exist only in some states. Their meshes: `effusions.ts` (P2). */
export const STATE_PARTS: readonly StatePart[] = Object.freeze([
  fluid('pericardial-fluid', 'Pericardial fluid', 'pericardium', inSac, pericardialFluid),
  fluid('pleural-fluid-left', 'Left pleural fluid', 'lung-left', (c) => c.pleuralFluid.leftMm > 0, pleuralFluidLeft),
  fluid('pleural-fluid-right', 'Right pleural fluid', 'lung-right', (c) => c.pleuralFluid.rightMm > 0, pleuralFluidRight),
]);

/**
 * The parameters the model answers to so far. A state that changes any other
 * is refused: a normal heart must never stand in for a pathology.
 */
export const MODELLED_CONDITIONS: readonly ConditionPath[] = Object.freeze([
  'lv.size', 'lv.inward', 'lv.lengthwise',
  'rv.size', 'rv.inward', 'rv.lengthwise',
  'septum.diastole', 'septum.systole',
  'ivc.size', 'ivc.collapse',
  'pericardialFluid.posteriorMm', 'pericardialFluid.anteriorMm',
  'pleuralFluid.leftMm', 'pleuralFluid.rightMm',
] as const);

/** The context round the heart, which no clock moves. Everything else follows the beat, and the IVC the breath as well. */
const STILL_PARTS: ReadonlySet<string> = new Set(['chest', 'sternum', 'lung-left', 'lung-right', 'liver', 'pleural-fluid-left', 'pleural-fluid-right']);
const BEATING: readonly Clock[] = ['cardiac'];
const BREATHING_PARTS: ReadonlySet<string> = new Set(['ivc-wall', 'ivc-lumen']);
const BEATING_AND_BREATHING: readonly Clock[] = ['cardiac', 'breathing'];

/** Most mesh data a model keeps, bytes; the phases used longest ago go first. One beat takes about 7 MB, so a case and the normal heart beside it fit. */
export const MESH_CACHE_BYTES = 20_000_000;

/** Displacements below this are no movement, mm (the rest meshes are rounded to 0.01). */
const MOVED_MM = 0.005;

export interface HeartModel {
  /** The rest heart: normal, end-diastole. */
  readonly rest: readonly Part[];
  /** The parts in this state, in painting order. Throws when the state needs a condition that is not modelled. */
  parts(state: HeartState): readonly Part[];
  /** Rest tissue to moved tissue for this state, and back. */
  motion(state: HeartState): TissueMotion;
  /** Mesh data held now, bytes. */
  cacheBytes(): number;
}

export interface HeartModelOptions {
  /** Instead of the effusions, leaflets and papillary muscles. */
  readonly stateParts?: readonly StatePart[];
  readonly cacheBytes?: number;
}

function moveMesh(mesh: PartMesh, motion: TissueMotion, known?: RestPoint[]): PartMesh {
  const p = mesh.positions;
  const out = Float32Array.from(p);
  let moved = false;
  if (known?.length === 0) for (let i = 0; i < p.length; i += 3) known.push({});
  for (let i = 0; i < p.length; i += 3) {
    const a: Vec3 = [p[i]!, p[i + 1]!, p[i + 2]!];
    const b = motion.toMoved(a, known?.[i / 3]);
    if (b === a) continue;
    out[i] = b[0];
    out[i + 1] = b[1];
    out[i + 2] = b[2];
    moved ||= Math.abs(b[0] - a[0]) > MOVED_MM || Math.abs(b[1] - a[1]) > MOVED_MM || Math.abs(b[2] - a[2]) > MOVED_MM;
  }
  return moved ? { positions: out, indices: mesh.indices } : mesh;
}

export function createHeartModel(rest: readonly Part[] = buildHeartModel(), options: HeartModelOptions = {}): HeartModel {
  const stateParts = options.stateParts ?? [...beatingParts(rest), ...RESHAPED_PARTS, ...STATE_PARTS];
  const limit = options.cacheBytes ?? MESH_CACHE_BYTES;
  const restIds = new Set(rest.map((p) => p.id));
  const restMeshes = new Map(rest.map((p) => [p.id, p.mesh]));
  for (const s of stateParts) if (!restIds.has(s.paintAfter)) throw new Error(`state part ${s.id} is painted after ${s.paintAfter}, which the model does not have`);

  // least recently used first (a Map keeps insertion order)
  const cache = new Map<string, { mesh: PartMesh; bytes: number }>();
  let held = 0;
  const cached = (key: string, build: () => { mesh: PartMesh; bytes: number }): PartMesh => {
    let hit = cache.get(key);
    if (hit) cache.delete(key);
    else {
      hit = build();
      held += hit.bytes;
    }
    cache.set(key, hit);
    for (const [k, old] of cache) {
      if (held <= limit) break;
      cache.delete(k);
      held -= old.bytes;
    }
    return hit.mesh;
  };
  const size = (a: ArrayLike<number>): number => (a as Partial<Float32Array>).byteLength ?? 8 * a.length;

  /** What tells one state's mesh of a part from another's. The conditions are written out once a state, not once a part. */
  type Key = (follows: readonly Clock[]) => string;
  const keyOf = (state: HeartState): Key => {
    const conditions = conditionsKey(state.conditions);
    return (follows) => `${conditions}|${follows.includes('cardiac') ? state.cardiac : ''}|${follows.includes('breathing') ? state.breathing : ''}`;
  };

  // the same vertices are moved for every phase
  const known = new Map<string, RestPoint[]>();
  const knownOf = (id: string): RestPoint[] => {
    let k = known.get(id);
    if (!k) known.set(id, (k = []));
    return k;
  };
  const isRestMesh = (id: string, mesh: PartMesh): boolean => restMeshes.get(id) === mesh;

  const moved = (id: string, mesh: PartMesh, key: Key, follows: readonly Clock[], motion: (follows: readonly Clock[]) => TissueMotion): PartMesh =>
    cached(`${id}|${key(follows)}`, () => {
      const m = moveMesh(mesh, motion(follows), isRestMesh(id, mesh) ? knownOf(id) : undefined);
      return { mesh: m, bytes: m === mesh ? 0 : size(m.positions) };
    });

  const own = (s: StatePart, state: HeartState, key: Key): PartMesh => {
    const { mesh } = s;
    if (!mesh) throw new Error(`${s.id} is not modelled yet`);
    return cached(`own ${s.id}|${key(s.follows)}`, () => {
      const m = mesh(state, rest);
      const place = rest.find((p) => p.id === s.id);
      if (place && place.mesh.positions.length !== m.positions.length) throw new Error(`${s.id} must keep its ${place.mesh.positions.length / 3} vertices in every state`);
      return { mesh: m, bytes: size(m.positions) + (place ? 0 : size(m.indices)) };
    });
  };

  return {
    rest,
    motion: tissueMotion,
    cacheBytes: () => held,
    parts(state) {
      if (isRest(state)) return rest;
      const unmodelled = changedConditions(state.conditions).filter((p) => !MODELLED_CONDITIONS.includes(p));
      if (unmodelled.length > 0) throw new Error(`heart conditions not modelled yet: ${unmodelled.join(', ')}`);
      const key = keyOf(state);
      // a part moves by its own clocks only, so its mesh is the same whatever the others show
      const by = new Map<readonly Clock[], TissueMotion>();
      const motionOf = (follows: readonly Clock[]): TissueMotion => {
        let m = by.get(follows);
        if (!m) by.set(follows, (m = tissueMotion({ ...state, cardiac: follows.includes('cardiac') ? state.cardiac : 0, breathing: follows.includes('breathing') ? state.breathing : 0 })));
        return m;
      };
      const present = stateParts.filter((s) => s.presentIn(state.conditions));
      const place = (s: StatePart): Part => {
        const shape = own(s, state, key);
        const mesh = STILL_PARTS.has(s.id) ? shape : moved(s.id, shape, key, s.follows.includes('breathing') ? BEATING_AND_BREATHING : BEATING, motionOf);
        const { id, label, colour, kind, inside } = s;
        return { id, label, colour, kind, ...(inside === undefined ? {} : { inside }), mesh };
      };
      return rest.flatMap((p) => {
        const instead = present.find((s) => s.id === p.id);
        const here = instead ? place(instead) : STILL_PARTS.has(p.id) ? p : { ...p, mesh: moved(p.id, p.mesh, key, BREATHING_PARTS.has(p.id) ? BEATING_AND_BREATHING : BEATING, motionOf) };
        return [here, ...present.filter((s) => s.paintAfter === p.id && !restIds.has(s.id)).map(place)];
      });
    },
  };
}
