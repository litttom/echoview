import type { Part, ScanPlane } from '../core';
import { answerRequest, type SliceFailure, type SliceReply, type SliceRequest, type SliceResponse } from './reply';

/**
 * Asynchronous slicing for the echo view (plan step B3): S1's `sliceParts` in
 * a Web Worker, latest request wins (at most one in flight; poses asked for
 * meanwhile collapse to the newest). Falls back to slicing on the main thread
 * in a later task when workers are unavailable. A slice that fails counts as
 * answered (F3): it is reported to `onFailure` and the next one goes ahead.
 */

export interface Slicer {
  /** Ask for a slice; returns its sequence number. */
  request(plane: ScanPlane): number;
  /** Resolves once the newest request so far has been answered, with a slice or a failure. */
  settled(): Promise<void>;
  /** Whether slicing runs in a worker. */
  readonly inWorker: boolean;
}

export function createSlicer(
  parts: () => readonly Part[],
  onSlice: (r: SliceResponse) => void,
  onFailure: (f: SliceFailure) => void,
): Slicer {
  let seq = 0;
  let answered = 0;
  let inFlight = false;
  let pending: SliceRequest | undefined;
  let waiters: (() => void)[] = [];
  let worker: Worker | undefined;
  let local: readonly Part[] | undefined;

  const advance = (): void => {
    if (pending) {
      const next = pending;
      pending = undefined;
      send(next);
    } else if (answered === seq) {
      const w = waiters;
      waiters = [];
      for (const f of w) f();
    }
  };

  const done = (r: SliceReply): void => {
    inFlight = false;
    answered = r.seq;
    try {
      if ('slice' in r) onSlice(r);
      else onFailure(r);
    } finally {
      // even if the listener throws, the next request must go out
      advance();
    }
  };

  const sliceHere = (req: SliceRequest): void => {
    setTimeout(() => done(answerRequest(() => (local ??= parts()), req)), 0);
  };

  let current: SliceRequest | undefined;
  const send = (req: SliceRequest): void => {
    inFlight = true;
    current = req;
    if (worker) worker.postMessage(req);
    else sliceHere(req);
  };

  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./slice.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<SliceReply>) => done(e.data);
      worker.onerror = (e) => {
        // the worker failed (e.g. could not load): slice on the main thread from now on
        e.preventDefault();
        worker?.terminate();
        worker = undefined;
        if (inFlight && current) sliceHere(current);
      };
    } catch {
      worker = undefined;
    }
  }

  return {
    request(plane) {
      const req = { seq: ++seq, plane };
      if (inFlight) pending = req;
      else send(req);
      return req.seq;
    },
    settled() {
      if (answered === seq) return Promise.resolve();
      return new Promise((r) => waiters.push(r));
    },
    get inWorker() {
      return worker !== undefined;
    },
  };
}
