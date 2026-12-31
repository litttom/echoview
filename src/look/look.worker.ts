import { createRenderer, type LookRenderer, type LookRequest } from './renderer';

/** Draws the look off the main thread, one request at a time (`layer.ts`). */
export type ToLookWorker = LookRequest;
/** `picture`: the last request, drawn; `null` when it could not be. `changed`: ask again, with the slice. */
export type FromLookWorker = { picture: ImageBitmap | null } | { changed: true };

const port = self as unknown as {
  onmessage: ((e: MessageEvent<ToLookWorker>) => void) | null;
  postMessage(m: FromLookWorker, transfer?: Transferable[]): void;
  /** For the browser tests, which take its context away. */
  lookCanvas?: OffscreenCanvas;
};
let renderer: LookRenderer | undefined;

port.onmessage = ({ data }) => {
  const canvas = (port.lookCanvas ??= new OffscreenCanvas(1, 1));
  renderer ??= createRenderer(canvas, () => port.postMessage({ changed: true }));
  const picture = renderer.draw(data) ? canvas.transferToImageBitmap() : null;
  port.postMessage({ picture }, picture ? [picture] : []);
};
