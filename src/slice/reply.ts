import { vertexNormals } from '../anatomy';
import { REST_STATE, type HeartState, type Part, type ScanPlane } from '../core';
import { sliceMemo, sliceParts, type Slice, type SliceMemo } from './geometry';

/**
 * What the views ask the one builder of moving meshes for, and the function
 * that answers, shared by the worker and the main-thread fallback
 * (`source.ts`). Every request gets exactly one reply: an error becomes a
 * failure instead of being thrown, so nobody waits for an answer that does
 * not come.
 */

export interface SliceRequest {
  readonly seq: number;
  readonly plane: ScanPlane;
  /** The heart's state; the rest heart when left out. */
  readonly state?: HeartState;
  /** Keep labels where the last slice at this plane had them (the later phases of a loop). */
  readonly steady?: boolean;
}
export interface SliceResponse {
  readonly seq: number;
  readonly slice: Slice;
  /** Time the builder worked on it, ms: the phase's meshes if they were new, and the cut. */
  readonly ms: number;
}
export interface SliceFailure {
  readonly seq: number;
  /** What went wrong, for the console. */
  readonly error: string;
  /** The phase of a loop that failed. */
  readonly frame?: number;
}
export type SliceReply = SliceResponse | SliceFailure;

/** The meshes of one state, for the 3D scene. */
export interface MeshRequest {
  readonly seq: number;
  readonly meshes: HeartState;
}
/** A part of the rest heart that is elsewhere in this state: the same vertices, moved. */
export interface MovedMesh {
  readonly id: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}
export interface MeshFrame {
  readonly state: HeartState;
  /** Only what moved: parts left out are as at rest. */
  readonly moved: readonly MovedMesh[];
  /** Parts the rest heart does not have (an effusion). */
  readonly added: readonly Part[];
}
export type MeshReply = { readonly seq: number; readonly meshes: MeshFrame } | SliceFailure;

export type WorkerRequest = SliceRequest | MeshRequest;
export type WorkerReply = SliceReply | MeshReply;

/** The model as the builder sees it: the parts in a state (`HeartModel.parts`). */
export type PartsAt = (state: HeartState) => readonly Part[];

export interface Answer {
  (req: SliceRequest): SliceReply;
  (req: MeshRequest): MeshReply;
  (req: WorkerRequest): WorkerReply;
}

function meshFrame(partsAt: PartsAt, state: HeartState): MeshFrame {
  const rest = new Map(partsAt(REST_STATE).map((p) => [p.id, p.mesh]));
  const parts = partsAt(state);
  return {
    state,
    moved: parts
      .filter((p) => rest.has(p.id) && rest.get(p.id) !== p.mesh)
      .map(({ id, mesh }) => ({ id, positions: mesh.positions instanceof Float32Array ? mesh.positions : Float32Array.from(mesh.positions), normals: vertexNormals(mesh) })),
    added: parts.filter((p) => !rest.has(p.id)),
  };
}

const samePlane = (a: ScanPlane, b: ScanPlane): boolean =>
  (['origin', 'lateral', 'depth', 'normal'] as const).every((k) => a[k].every((x, i) => x === b[k][i]));

/** Answers requests from one model, remembering what it cut at the current plane. */
export function answerer(partsAt: PartsAt): Answer {
  let memo: { plane: ScanPlane; at: SliceMemo } | undefined;
  const answer = (req: WorkerRequest): WorkerReply => {
    try {
      if ('meshes' in req) return { seq: req.seq, meshes: meshFrame(partsAt, req.meshes) };
      const t0 = performance.now();
      const parts = partsAt(req.state ?? REST_STATE);
      if (!memo || !samePlane(memo.plane, req.plane)) memo = { plane: req.plane, at: sliceMemo() };
      const slice = sliceParts(parts, req.plane, { memo: memo.at, steady: req.steady ?? false });
      return { seq: req.seq, slice, ms: performance.now() - t0 };
    } catch (e) {
      memo = undefined; // whatever broke must not reach the next request
      return { seq: req.seq, error: e instanceof Error ? e.message : String(e) };
    }
  };
  return answer as Answer;
}

/** Answers a single slice request. */
export function answerRequest(parts: PartsAt, req: SliceRequest): SliceReply {
  return answerer(parts)(req);
}
