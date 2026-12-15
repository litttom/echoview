/// <reference lib="webworker" />
import { buildHeartModel } from '../anatomy';
import { sliceParts } from './geometry';
import type { SliceRequest, SliceResponse } from './slicer';

/**
 * Slices the heart model off the main thread (plan step B3): S1's
 * `sliceParts` takes ~12 ms per pose on a laptop, ~50 ms on a 4x-throttled
 * phone-class CPU, too long for a frame. The model is built here once.
 */
const parts = buildHeartModel();

self.onmessage = (e: MessageEvent<SliceRequest>) => {
  const t0 = performance.now();
  const slice = sliceParts(parts, e.data.plane);
  const msg: SliceResponse = { seq: e.data.seq, slice, ms: performance.now() - t0 };
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
};
