import type { HeartState } from '../core';
import type { Slice } from '../slice/geometry';
import type { EchoLayout } from '../slice/image';
import type { FromLookWorker, ToLookWorker } from './look.worker';
import { createRenderer, type LookRequest } from './renderer';

/**
 * The ultrasound look as a picture under the echo image's labels and
 * highlight (plan v2, step R3): S1's slice drawn with WebGL 2 in a worker, so
 * neither the drawing nor a slow graphics chip holds up the page, and handed
 * back as a finished picture. The browser stacks the two canvases; the layer
 * says when a picture goes up, so the labels can change in the same frame
 * (R4). It only paints: picking, labels and quiz checks read the slice.
 */
export interface LookLayer {
  /** Goes right under the echo canvas, in the same box. Hidden while there is no look to show. */
  readonly element: HTMLCanvasElement;
  /**
   * Ask for the look of a slice, and of the heart's state in it so that the
   * grain moves with the tissue (the rest heart when left out). While one is
   * being drawn only the newest request waits.
   */
  draw(want: LookWanted): LookAnswer;
  hide(): void;
  /** The picture on screen is the last one asked for. */
  shown(): boolean;
}

export interface LookWanted {
  readonly slice: Slice;
  readonly state?: HeartState | undefined;
  readonly layout: EchoLayout;
  /** Device pixels per CSS pixel. */
  readonly scale: number;
  readonly colour: boolean;
}

/**
 * `shown`: this picture is on screen. `coming`: an older one is; `picture`
 * tells when the next goes up. `none`: there is no picture, because the first
 * is still being drawn or none can be (no WebGL 2, or its context is lost):
 * paint the plain image.
 */
export type LookAnswer = 'shown' | 'coming' | 'none';

export interface LookEvents {
  /** This picture has just gone up: paint what belongs on it now, so both change in one frame. */
  picture(of: LookWanted): void;
  /** The look went away or may be back: paint again. */
  changed(): void;
}

const same = (a: LookWanted | undefined, b: LookWanted): boolean =>
  a !== undefined && a.slice === b.slice && a.layout === b.layout && a.scale === b.scale && a.colour === b.colour;

/** Device pixels: the full width, and down only to the end of the sector, as a tall view is half empty. */
function pictureSize({ viewport: v, apex, pxPerMm, sector }: EchoLayout, scale: number): { width: number; height: number } {
  const end = Math.ceil((apex.y + sector.depthMm * pxPerMm + 1) * scale);
  return { width: Math.round(v.width * scale), height: Math.min(Math.round(v.height * scale), end) };
}

/** Whether a worker can draw with WebGL 2 and hand the picture over (Safari 16 has workers with a canvas, but only a 2D one). */
function workerCanDraw(): boolean {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
  if (!('transferToImageBitmap' in OffscreenCanvas.prototype) || typeof ImageBitmapRenderingContext === 'undefined') return false;
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

/** Nothing starts before the first `draw`. */
export function createLookLayer(events: LookEvents): LookLayer {
  const element = document.createElement('canvas');
  element.className = 'view-canvas look-canvas';
  element.setAttribute('aria-hidden', 'true');
  element.hidden = true;

  let send: ((request: LookRequest) => void) | undefined;
  /** `false` once a picture could not be drawn, until the renderer reports a change. */
  let available = true;
  /** Wanted now; `undefined` while the look is hidden. */
  let wanted: LookWanted | undefined;
  let drawing: LookWanted | undefined;
  /** The last picture drawn, also while hidden. */
  let drawn: LookWanted | undefined;
  /** The slice the renderer holds. */
  let held: Slice | undefined;
  /** Inside `draw`: its answer says what is on screen, no event needed. */
  let asking = false;

  const next = (): void => {
    if (!send || !wanted || drawing) return;
    if (same(drawn, wanted)) {
      element.hidden = false;
      return;
    }
    drawing = wanted;
    const { slice, state, layout, scale, colour } = drawing;
    const fresh = held !== slice;
    held = slice;
    send({ ...(fresh ? { slice, ...(state ? { state } : {}) } : {}), layout, colour, scale, ...pictureSize(layout, scale) });
  };

  /** The request being drawn is answered; `put` brings its picture on screen, `null` when it could not be drawn. */
  const done = (put: (() => void) | null): void => {
    const was = drawing;
    drawing = undefined;
    if (!put) {
      drawn = held = undefined;
      element.hidden = true;
      if (available) {
        available = false;
        events.changed();
      }
    } else if (was) {
      put();
      drawn = was;
      // the box fits the picture in it, not the one asked for next
      element.style.height = `${pictureSize(was.layout, was.scale).height / was.scale}px`;
      if (wanted) {
        element.hidden = false;
        if (!asking) events.picture(was);
      }
      next();
    }
  };

  /** The context is lost or back: ask again, and see. */
  const retry = (): void => {
    drawn = held = undefined;
    available = true;
    element.hidden = true;
    events.changed();
  };

  const start = (): void => {
    const screen = workerCanDraw() ? element.getContext('bitmaprenderer') : null;
    if (screen) {
      const worker = new Worker(new URL('./look.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<FromLookWorker>) => {
        if ('changed' in data) return retry();
        const { picture } = data;
        done(picture && (() => screen.transferFromImageBitmap(picture)));
      };
      worker.onerror = (e) => {
        console.error(`EchoView: the ultrasound look is off: ${e.message}`);
        done(null);
      };
      send = (request) => worker.postMessage(request satisfies ToLookWorker);
    } else {
      const renderer = createRenderer(element, retry);
      send = (request) => done(renderer.draw(request) ? () => {} : null);
    }
  };

  return {
    element,
    draw(want) {
      if (!available) return 'none';
      asking = true;
      try {
        if (!send) start();
        wanted = want;
        next();
      } catch (e) {
        console.error(`EchoView: the ultrasound look is off: ${String(e)}`);
        available = false;
        element.hidden = true;
      } finally {
        asking = false;
      }
      if (element.hidden) return 'none';
      return same(drawn, want) ? 'shown' : 'coming';
    },
    hide() {
      wanted = undefined;
      element.hidden = true;
    },
    shown: () => wanted !== undefined && !element.hidden && same(drawn, wanted),
  };
}
