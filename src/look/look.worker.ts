import { createRenderer, type LookRenderer, type LookRequest } from './renderer';

/** Draws the look off the main thread: first message the canvas, then one request at a time (`layer.ts`). */
export type ToLookWorker = { canvas: OffscreenCanvas } | { request: LookRequest };
/** `done`: the last request was drawn, or could not be. `changed`: ask again, with the slice. */
export type FromLookWorker = { done: boolean } | { changed: true };

const port = self as unknown as {
  onmessage: ((e: MessageEvent<ToLookWorker>) => void) | null;
  postMessage(m: FromLookWorker): void;
  /** For the browser tests, which take its context away. */
  lookCanvas?: OffscreenCanvas;
};
let renderer: LookRenderer | undefined;

port.onmessage = ({ data }) => {
  if ('canvas' in data) {
    port.lookCanvas = data.canvas;
    renderer = createRenderer(data.canvas, () => port.postMessage({ changed: true }));
  } else {
    port.postMessage({ done: renderer?.draw(data.request) ?? false });
  }
};
