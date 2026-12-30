/**
 * The app's gesture map (plan doc §3 B1): which screen region answers which
 * touch gesture. Later steps (B2 scene, B4 controls, M1 highlighting) plug
 * their handlers into these actions instead of inventing their own.
 *
 * Regions, top to bottom at 390x844: toggle rows, the view area (a main view
 * with a small inset in its corner) and the controls panel. The view area
 * shows two contents: the 2D echo image and the 3D scene; tapping the inset
 * swaps them.
 */

export type Slot = 'main' | 'inset';
export type Content = 'echo' | 'scene';
export type Gesture = 'tap' | 'drag' | 'pinch';

export type ViewAction =
  | 'highlight' // pick the structure under the finger (M1)
  | 'swap' // swap main and inset contents
  | 'orbit' // rotate the 3D camera around the heart (B2)
  | 'zoom' // move the 3D camera in or out (B2)
  | 'none';

/** What a gesture does in the view area, by slot and content. */
export const VIEW_GESTURES: Readonly<Record<Slot, Readonly<Record<Content, Readonly<Record<Gesture, ViewAction>>>>>> =
  Object.freeze({
    main: Object.freeze({
      echo: Object.freeze({ tap: 'highlight', drag: 'none', pinch: 'none' }),
      scene: Object.freeze({ tap: 'highlight', drag: 'orbit', pinch: 'zoom' }),
    }),
    inset: Object.freeze({
      echo: Object.freeze({ tap: 'swap', drag: 'none', pinch: 'none' }),
      scene: Object.freeze({ tap: 'swap', drag: 'orbit', pinch: 'none' }),
    }),
  });

/**
 * What a drag in the 3D scene may start on (version 2, step H1): the probe
 * itself, its Turn or Tilt handle, or anything else.
 */
export type SceneTarget = 'probe' | 'turn' | 'tilt' | 'elsewhere';

export type SceneDragAction =
  | 'slide' // slide the probe over the chest skin
  | 'turn' // turn the probe about its beam
  | 'tilt' // lean the probe in any direction about its face
  | 'orbit';

/** What a one-finger drag does with the scene in the main view, by what it started on. In the inset it only orbits. */
export const SCENE_DRAGS: Readonly<Record<SceneTarget, SceneDragAction>> = Object.freeze({
  probe: 'slide',
  turn: 'turn',
  tilt: 'tilt',
  elsewhere: 'orbit',
});

/** A touch this near (CSS px) to the probe or the middle of a handle is on it: targets are at least 44 px across. */
export const TOUCH_RADIUS_PX = 24;

export function viewAction(slot: Slot, content: Content, gesture: Gesture): ViewAction {
  return VIEW_GESTURES[slot][content][gesture];
}

/**
 * Outside the view area: the toggle rows take taps only; the controls panel
 * takes taps on buttons and drags only on its two sliders (horizontal =
 * rotation about the beam, vertical = tilt). Nothing in the app scrolls or
 * zooms the page; the shell fits the viewport.
 */
export const PANEL_GESTURES = Object.freeze({
  toggles: Object.freeze(['tap'] as const),
  controls: Object.freeze(['tap', 'drag-slider'] as const),
});

/** A pointer that moved less than this (CSS px) counts as a tap. */
export const TAP_SLOP_PX = 10;
/** A pointer held longer than this (ms) is not a tap, even if it stayed still. */
export const TAP_MAX_MS = 500;

export interface PointerSample {
  readonly x: number;
  readonly y: number;
  /** Milliseconds, any monotonic clock. */
  readonly t: number;
}

/**
 * Classify one finished single-pointer gesture from its down and up samples
 * and the largest distance it travelled from the down point.
 * 'press' is a still, long touch: it maps to nothing in v1.
 */
export function classifyPointer(
  down: PointerSample,
  up: PointerSample,
  maxTravelPx: number,
): 'tap' | 'drag' | 'press' {
  const travel = Math.max(maxTravelPx, Math.hypot(up.x - down.x, up.y - down.y));
  if (travel >= TAP_SLOP_PX) return 'drag';
  return up.t - down.t <= TAP_MAX_MS ? 'tap' : 'press';
}
