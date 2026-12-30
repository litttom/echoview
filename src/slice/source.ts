import { createHeartModel } from '../anatomy';
import type { HeartState } from '../core';
import { answerer, type Answer, type MeshReply, type PartsAt, type SliceReply, type SliceRequest, type WorkerReply, type WorkerRequest } from './reply';

/**
 * The page's line to the one builder of slices and moving meshes (plan step
 * K1, v2 §4 decision 2): a Web Worker, or the same code on the main thread
 * when workers are unavailable or this one fails. The echo image and the 3D
 * scene share one source, so a phase is built once for both.
 */
export interface HeartSource {
  slice(req: Omit<SliceRequest, 'seq'>, done: (r: SliceReply) => void): void;
  /** The parts that move, as they are in `state`. */
  meshes(state: HeartState, done: (r: MeshReply) => void): void;
  /** Whether the work runs in a worker. */
  readonly inWorker: boolean;
}

export interface HeartSourceOptions {
  /** Makes the model for the main-thread fallback, only if it is needed. */
  readonly local?: () => PartsAt;
}

export function createHeartSource({ local = () => createHeartModel().parts }: HeartSourceOptions = {}): HeartSource {
  let seq = 0;
  const open = new Map<number, { req: WorkerRequest; done: (r: WorkerReply) => void }>();
  let worker: Worker | undefined;
  let answer: Answer | undefined;

  const settle = (r: WorkerReply): void => {
    const o = open.get(r.seq);
    open.delete(r.seq);
    o?.done(r);
  };
  const here = (req: WorkerRequest): void => {
    setTimeout(() => {
      let r: WorkerReply;
      try {
        r = (answer ??= answerer(local()))(req);
      } catch (e) {
        r = { seq: req.seq, error: e instanceof Error ? e.message : String(e) };
      }
      settle(r);
    }, 0);
  };

  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./slice.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<WorkerReply>) => settle(e.data);
      worker.onerror = (e) => {
        // the worker failed (e.g. could not load): work on the main thread from now on
        e.preventDefault();
        worker?.terminate();
        worker = undefined;
        for (const { req } of open.values()) here(req);
      };
    } catch {
      worker = undefined;
    }
  }

  const send = (req: WorkerRequest, done: (r: WorkerReply) => void): void => {
    open.set(req.seq, { req, done });
    if (worker) worker.postMessage(req);
    else here(req);
  };
  return {
    slice: (req, done) => send({ ...req, seq: ++seq }, done as (r: WorkerReply) => void),
    meshes: (state, done) => send({ seq: ++seq, meshes: state }, done as (r: WorkerReply) => void),
    get inWorker() {
      return worker !== undefined;
    },
  };
}
