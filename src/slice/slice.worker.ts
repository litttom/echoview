/// <reference lib="webworker" />
import { createHeartModel } from '../anatomy';
import { answerer, type WorkerRequest } from './reply';

/**
 * The one builder of moving meshes (v2 §4 decision 2), off the main thread:
 * it holds the heart model, cuts slices for the echo image and hands the 3D
 * scene the meshes of each phase. Full slices take ~12 ms per pose on a
 * laptop, ~50 ms on a phone; the later phases of a loop a fraction of that.
 */
const answer = answerer(createHeartModel().parts);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(answer(e.data));
};
