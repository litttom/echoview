/// <reference lib="webworker" />
import { buildHeartModel } from '../anatomy';
import { answerRequest, type SliceRequest } from './reply';

/**
 * Slices the heart model off the main thread (plan step B3): S1's
 * `sliceParts` takes ~12 ms per pose on a laptop, ~50 ms on a 4x-throttled
 * phone-class CPU, too long for a frame. The model is built here once.
 */
const parts = buildHeartModel();

self.onmessage = (e: MessageEvent<SliceRequest>) => {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(answerRequest(() => parts, e.data));
};
