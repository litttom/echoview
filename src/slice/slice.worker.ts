/// <reference lib="webworker" />
import { createHeartModel } from '../anatomy';
import { answerer, type Answer, type WorkerRequest, type WorkerStart } from './reply';

/**
 * The one builder of moving meshes (v2 §4 decision 2), off the main thread:
 * it holds the heart model, cuts slices for the echo image and hands the 3D
 * scene the meshes of each phase. Full slices take ~12 ms per pose on a
 * laptop, ~50 ms on a phone; the later phases of a loop a fraction of that.
 */
let answer: Answer | undefined;

self.onmessage = (e: MessageEvent<WorkerRequest | WorkerStart>) => {
  if ('rest' in e.data) answer = answerer(createHeartModel(e.data.rest).parts);
  else (self as unknown as DedicatedWorkerGlobalScope).postMessage(answer!(e.data));
};
