import type { Slice } from '../slice/geometry';
import type { EchoLayout } from '../slice/image';
import type { FromLookWorker, ToLookWorker } from './look.worker';
import { createRenderer, type LookRequest } from './renderer';

/**
 * The ultrasound look as a picture under the echo image's labels and
 * highlight (plan v2, step R3): S1's slice drawn on a WebGL 2 canvas of its
 * own, in a worker, so neither the drawing nor a slow graphics chip holds up
 * the page. The browser stacks the two canvases. It only paints: picking,
 * labels and quiz checks read the slice.
 */
export interface LookLayer {
  /** Goes right under the echo canvas, in the same box. Hidden while there is no look to show. */
  readonly element: HTMLCanvasElement;
  /**
   * Ask for the look of a slice, `scale` device pixels per CSS pixel. It
   * appears a moment later; while one is being drawn only the newest request
   * waits. `false` while there is no picture to show, because the first one is
   * still being drawn or none can be (no WebGL 2, or its context is lost): the
   * caller paints the plain image, and `changed` says when to paint again.
   */
  draw(slice: Slice, layout: EchoLayout, scale: number, colour: boolean): boolean;
  hide(): void;
  /** The picture on screen is the last one asked for. */
  shown(): boolean;
}

interface Asked {
  readonly slice: Slice;
  readonly layout: EchoLayout;
  readonly scale: number;
  readonly colour: boolean;
}
const same = (a: Asked | undefined, b: Asked): boolean =>
  a !== undefined && a.slice === b.slice && a.layout === b.layout && a.scale === b.scale && a.colour === b.colour;

/** Device pixels: the full width, and down only to the end of the sector, as a tall view is half empty. */
function pictureSize({ viewport: v, apex, pxPerMm, sector }: EchoLayout, scale: number): { width: number; height: number } {
  const end = Math.ceil((apex.y + sector.depthMm * pxPerMm + 1) * scale);
  return { width: Math.round(v.width * scale), height: Math.min(Math.round(v.height * scale), end) };
}

/** Whether a worker can draw with WebGL 2 (Safari 16 has workers with a canvas, but only a 2D one). */
function workerCanDraw(): boolean {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
  if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return false;
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

/** `changed`: the look appeared or went away; paint again. Nothing starts before the first `draw`. */
export function createLookLayer(changed: () => void): LookLayer {
  const element = document.createElement('canvas');
  element.className = 'view-canvas look-canvas';
  element.setAttribute('aria-hidden', 'true');
  element.hidden = true;

  let send: ((request: LookRequest) => void) | undefined;
  /** `false` once a picture could not be drawn, until the renderer reports a change. */
  let available = true;
  /** Wanted now; `undefined` while the look is hidden. */
  let wanted: Asked | undefined;
  let drawing: Asked | undefined;
  /** The last picture drawn, also while hidden. */
  let drawn: Asked | undefined;
  /** The slice the renderer holds. */
  let held: Slice | undefined;

  const next = (): void => {
    if (!send || !wanted || drawing) return;
    if (same(drawn, wanted)) {
      element.hidden = false;
      return;
    }
    drawing = wanted;
    const { slice, layout, scale, colour } = drawing;
    const fresh = held !== slice;
    held = slice;
    send({ ...(fresh ? { slice } : {}), layout, colour, scale, ...pictureSize(layout, scale) });
  };

  const done = (ok: boolean): void => {
    const was = drawing;
    drawing = undefined;
    if (!ok) {
      drawn = held = undefined;
      element.hidden = true;
      if (available) {
        available = false;
        changed();
      }
    } else if (was) {
      drawn = was;
      // the box fits the picture in it, not the one asked for next
      element.style.height = `${pictureSize(was.layout, was.scale).height / was.scale}px`;
      if (wanted && element.hidden) {
        element.hidden = false;
        changed();
      }
      next();
    }
  };

  /** The context is lost or back: ask again, and see. */
  const retry = (): void => {
    drawn = held = undefined;
    available = true;
    element.hidden = true;
    changed();
  };

  const start = (): void => {
    if (workerCanDraw()) {
      const worker = new Worker(new URL('./look.worker.ts', import.meta.url), { type: 'module' });
      const post = (m: ToLookWorker, transfer: Transferable[] = []): void => worker.postMessage(m, transfer);
      const canvas = element.transferControlToOffscreen();
      post({ canvas }, [canvas]);
      worker.onmessage = ({ data }: MessageEvent<FromLookWorker>) => ('done' in data ? done(data.done) : retry());
      worker.onerror = (e) => {
        console.error(`EchoView: the ultrasound look is off: ${e.message}`);
        done(false);
      };
      send = (request) => post({ request });
    } else {
      const renderer = createRenderer(element, retry);
      send = (request) => done(renderer.draw(request));
    }
  };

  return {
    element,
    draw(slice, layout, scale, colour) {
      if (!available) return false;
      if (!send) {
        try {
          start();
        } catch (e) {
          console.error(`EchoView: the ultrasound look is off: ${String(e)}`);
          available = false;
          return false;
        }
      }
      wanted = { slice, layout, scale, colour };
      next();
      return !element.hidden;
    },
    hide() {
      wanted = undefined;
      element.hidden = true;
    },
    shown: () => wanted !== undefined && !element.hidden && same(drawn, wanted),
  };
}
