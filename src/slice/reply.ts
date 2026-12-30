import type { Part, ScanPlane } from '../core';
import { sliceParts, type Slice } from './geometry';

/**
 * The slicer's messages, and the one function that answers a request, shared
 * by the worker and the main-thread fallback. Every request gets exactly one
 * reply: a slicing error becomes a `SliceFailure` instead of being thrown, so
 * the slicer never waits for an answer that does not come.
 */

export interface SliceRequest {
  readonly seq: number;
  readonly plane: ScanPlane;
}
export interface SliceResponse {
  readonly seq: number;
  readonly slice: Slice;
  /** Time the slicing took, ms. */
  readonly ms: number;
}
export interface SliceFailure {
  readonly seq: number;
  /** What went wrong, for the console. */
  readonly error: string;
}
export type SliceReply = SliceResponse | SliceFailure;

export function answerRequest(parts: () => readonly Part[], req: SliceRequest): SliceReply {
  try {
    const model = parts();
    const t0 = performance.now();
    const slice = sliceParts(model, req.plane);
    return { seq: req.seq, slice, ms: performance.now() - t0 };
  } catch (e) {
    return { seq: req.seq, error: e instanceof Error ? e.message : String(e) };
  }
}
