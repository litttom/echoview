import { buildHeartModel, createHeartModel } from '../anatomy';
import type { HeartState, Part } from '../core';
import { answerer, type Answer, type MeshReply, type PartsAt, type SliceReply, type SliceRequest, type WorkerReply, type WorkerRequest, type WorkerStart } from './reply';

/**
 * The page's line to the one builder of slices and moving meshes (plan step
 * K1, v2 §4 decision 2): a Web Worker, or the same code on the main thread
 * when workers are unavailable or this one fails. The echo image and the 3D
 * scene share one source, so a phase is built once for both.
 */
export interface HeartSource {
  slice(req: Omit<SliceRequest, 'seq'>, done: (r: SliceReply) => void): void;
  /** The parts that move, as they are in `state`; with `like`, only those that are different in that state. */
  meshes(state: HeartState, done: (r: MeshReply) => void, like?: HeartState): void;
  /** Whether the work runs in a worker. */
  readonly inWorker: boolean;
}

export interface HeartSourceOptions {
  /** The rest heart, if the page has it already: then nobody builds it a second time. */
  readonly rest?: readonly Part[];
  /** Makes the model for the main-thread fallback, only if it is needed. */
  readonly local?: () => PartsAt;
}

/** Without a worker: how long to go on answering before the page gets its turn, ms. */
const TURN_MS = 16;

export function createHeartSource({ rest, local = () => createHeartModel(rest).parts }: HeartSourceOptions = {}): HeartSource {
  let seq = 0;
  const open = new Map<number, { req: WorkerRequest; done: (r: WorkerReply) => void }>();
  let worker: Worker | undefined;
  let answer: Answer | undefined;

  const settle = (r: WorkerReply): void => {
    const o = open.get(r.seq);
    open.delete(r.seq);
    o?.done(r);
  };
  // a timer of its own for each request would cost more waiting (browsers make it 4 ms) than most answers take
  const queue: WorkerRequest[] = [];
  let turn = false;
  // a message and not a timer: a timer set by a timer waits 4 ms before it goes off
  const turns = new MessageChannel();
  turns.port1.onmessage = () => work();
  const work = (): void => {
    const until = performance.now() + TURN_MS;
    try {
      do {
        const req = queue.shift()!;
        let r: WorkerReply;
        try {
          r = (answer ??= answerer(local()))(req);
        } catch (e) {
          r = { seq: req.seq, error: e instanceof Error ? e.message : String(e) };
        }
        settle(r);
      } while (queue.length > 0 && performance.now() < until);
    } finally {
      // even if a listener throws, the others get their answers
      turn = queue.length > 0;
      if (turn) turns.port2.postMessage(0);
    }
  };
  const here = (req: WorkerRequest): void => {
    queue.push(req);
    if (turn) return;
    turn = true;
    setTimeout(work, 0);
  };

  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./slice.worker.ts', import.meta.url), { type: 'module' });
      worker.postMessage({ rest: rest ?? buildHeartModel() } satisfies WorkerStart);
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
    meshes: (state, done, like) => send({ seq: ++seq, meshes: state, ...(like ? { like } : {}) }, done as (r: WorkerReply) => void),
    get inWorker() {
      return worker !== undefined;
    },
  };
}
