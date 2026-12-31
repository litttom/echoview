import type { HeartState, ScanPlane } from '../core';
import type { Slice } from './geometry';
import type { SliceFailure, SliceReply, SliceResponse } from './reply';
import type { HeartSource } from './source';

/**
 * Asynchronous slicing for the echo view (plan steps B3 and K1). The latest
 * request wins: at most one pose is in flight, and poses asked for meanwhile
 * collapse to the newest. A request may ask for a loop: the phase to show now
 * comes first, the others follow in playing order while the pose stays, a few
 * asked for ahead so a busy page does not hold the builder up; a new request
 * drops what is left. A slice that fails counts as answered (F3): it
 * is reported to `onFailure` and the next one goes ahead.
 *
 * A loop lasts a breath, several beats (R2). Its first beat is cut whole; of
 * the others only what breathing moves is sent, and the rest is shared with the
 * same phase of the first.
 */

/** The states of a loop and the index of the one to show first. */
export interface LoopRequest {
  readonly states: readonly HeartState[];
  readonly at: number;
  /** Phases wanted right after it, before the others. */
  readonly soon?: readonly number[];
}
/** A slice, its request's number and its place in the loop (0 without a loop). */
export interface LoopSlice extends Omit<SliceResponse, 'order'> {
  readonly frame: number;
}

export interface Slicer {
  /** Ask for a slice of the rest heart, or for a loop; returns the request's number. */
  request(plane: ScanPlane, loop?: LoopRequest): number;
  /** Resolves once the first slice of the newest request has been answered, with a slice or a failure. */
  settled(): Promise<void>;
  /** Resolves once every slice of the newest request has been answered. */
  looped(): Promise<void>;
}

/**
 * Most phases of a loop asked for before the last ones are back; it starts with
 * one and grows with each answer, so a moving probe's next pose has little to
 * wait behind.
 */
const AHEAD = 6;
/** The same for phases of a later beat: they take the builder next to no time, so the waiting would be most of it. */
const AHEAD_LIKE = 24;

interface Job {
  readonly seq: number;
  readonly plane: ScanPlane;
  readonly loop: LoopRequest | undefined;
  /** Slices asked for and answered so far. */
  sent: number;
  answered: number;
  /** One whole slice of each cardiac phase, with its state. */
  readonly whole: Map<number, { readonly state: HeartState; readonly slice: Slice }>;
  /** The phases in the order they are asked for. */
  readonly order: readonly number[];
}

/** The phase to show now, those wanted soon, then the others in playing order. */
function inOrder(loop: LoopRequest | undefined): readonly number[] {
  if (!loop) return [0];
  const n = loop.states.length;
  return [...new Set([loop.at, ...(loop.soon ?? []), ...loop.states.map((_, i) => (loop.at + i) % n)])];
}

/** The whole slice for a reply: what it leaves out is as in `like`. */
function complete({ slice, order }: SliceResponse, like: Slice | undefined): Slice {
  if (!order || !like) return slice;
  const sent = new Map(slice.regions.map((r) => [r.partId, r]));
  if (sent.size === 0 && order.length === like.regions.length) return like;
  const there = new Map(like.regions.map((r) => [r.partId, r]));
  return { ...slice, regions: order.flatMap((id) => sent.get(id) ?? there.get(id) ?? []) };
}

export function createSlicer(source: HeartSource, onSlice: (r: LoopSlice) => void, onFailure: (f: SliceFailure) => void): Slicer {
  let newest: Job | undefined;
  let poseInFlight = false;
  let waiting: { until: () => boolean; go: () => void }[] = [];

  const total = (j: Job): number => j.order.length;
  const settled = (): boolean => !newest || newest.answered > 0;
  const looped = (): boolean => !newest || newest.answered === total(newest);

  /** The whole slice that differs from the job's nth only in what breathing moves, if it is there. */
  const likeFor = (job: Job, n: number) => {
    const state = job.loop?.states[job.order[n]!];
    return state && job.whole.get(state.cardiac);
  };

  const next = (): void => {
    const ready = waiting.filter((w) => w.until());
    waiting = waiting.filter((w) => !ready.includes(w));
    for (const w of ready) w.go();
    if (!newest) return;
    if (newest.sent === 0) {
      if (!poseInFlight) send(newest);
      return;
    }
    if (newest.answered === 0) return;
    while (newest.sent < total(newest) && newest.sent - newest.answered < Math.min(likeFor(newest, newest.sent) ? AHEAD_LIKE : AHEAD, newest.answered)) send(newest);
  };

  const send = (job: Job): void => {
    const first = job.sent === 0;
    const frame = job.order[job.sent]!;
    const state = job.loop?.states[frame];
    const like = likeFor(job, job.sent);
    job.sent++;
    if (first) poseInFlight = true;
    source.slice({ plane: job.plane, ...(state ? { state } : {}), ...(first ? {} : { steady: true }), ...(like ? { like: like.state } : {}) }, (r: SliceReply) => {
      if (first) poseInFlight = false;
      job.answered++;
      try {
        // the probe has moved on: later phases of the old pose are no use, its first image still is
        if (!first && job !== newest) return;
        if ('slice' in r) {
          const slice = complete(r, like?.slice);
          if (state && !like) job.whole.set(state.cardiac, { state, slice });
          onSlice({ slice, ms: r.ms, seq: job.seq, frame });
        }
        else onFailure({ ...r, seq: job.seq, ...(job.loop ? { frame } : {}) });
      } finally {
        // even if the listener throws, the next slice must go out
        next();
      }
    });
  };

  const when = (until: () => boolean): Promise<void> => (until() ? Promise.resolve() : new Promise((go) => waiting.push({ until, go })));
  return {
    request(plane, loop) {
      newest = { seq: (newest?.seq ?? 0) + 1, plane, loop, sent: 0, answered: 0, whole: new Map(), order: inOrder(loop) };
      next();
      return newest.seq;
    },
    settled: () => when(settled),
    looped: () => when(looped),
  };
}
