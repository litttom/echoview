import { add, cross, dot, norm, scale, sub, type ProbePose, type Vec3 } from '../core';
import type { ProbeControls, Skin } from '../controls';
import type { SceneCamera, SceneView } from '../scene';
import { SCENE_DRAGS, TOUCH_RADIUS_PX, type SceneTarget } from './gestures';
import type { Point } from './pointer';

/**
 * Moving the probe by touch in the 3D view (version 2, step H1): what a drag
 * starts on, what it does to the probe, and the ring and two handles drawn
 * over the scene. Nothing here holds a pose: a drag step reads the controls'
 * pose and the last frame's camera, and calls a setter of the controls.
 */

/** How far from the probe face the handles sit, CSS px. */
export const HANDLE_RADIUS_PX = 66;
/** The part of the probe that can be grabbed: from its face this far along the handle, mm. */
const GRAB_MM = 60;
/** Leaning: degrees per CSS px, so the probe's tail about follows the finger. */
const TILT_DEG_PER_PX = 0.8;
/** Handle positions tried when the first is taken: degrees round the probe. */
const DETOURS = [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100, 120, -120];
/** Drawn handle size, CSS px (`style.css`); also the least distance between the two. */
const HANDLE_PX = 48;

const RAD = Math.PI / 180;

export interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface ProbeLayout {
  /** The probe's face on screen. */
  readonly face: Point;
  /** The end of the part that can be grabbed. */
  readonly tail: Point;
  /** `null` when there is no free place in the view. */
  readonly turn: Point | null;
  readonly tilt: Point | null;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** +1 when a clockwise turn on screen is clockwise looking along the beam, −1 when the beam points at the viewer. */
export const turnSense = (pose: ProbePose, camera: SceneCamera): 1 | -1 => (dot(pose.beam, camera.back) <= 0 ? 1 : -1);

/**
 * Which way the marker points on screen, degrees clockwise from the top. It is
 * measured round the beam, not on the picture, so a turn of the probe by 10°
 * moves the handle by 10° from wherever the probe is seen.
 */
export function markerAngle(pose: ProbePose, camera: SceneCamera): number {
  const across = (v: Vec3): Vec3 => sub(v, scale(pose.beam, dot(v, pose.beam)));
  // "up" round the beam; seen from straight above or below the beam's line that is the screen's depth instead
  const up = across(camera.up);
  const top = norm(up) > 0.05 ? up : across(camera.back);
  const angle = Math.atan2(dot(cross(top, pose.marker), pose.beam), dot(top, pose.marker)) / RAD;
  return angle * turnSense(pose, camera);
}

/** Where the probe and its handles are on screen; the handles keep clear of the view's edges and of `taken`. */
export function layoutProbe(pose: ProbePose, camera: SceneCamera, taken: readonly Rect[] = []): ProbeLayout {
  const face = camera.project(pose.position);
  const tail = camera.project(add(pose.position, scale(pose.beam, -GRAB_MM)));
  const r = HANDLE_PX / 2;
  const free = (p: Point): boolean =>
    p.x >= r && p.y >= r && p.x <= camera.width - r && p.y <= camera.height - r &&
    !taken.some((t) => p.x > t.x0 - r && p.x < t.x1 + r && p.y > t.y0 - r && p.y < t.y1 + r);
  const place = (angle: number, other: Point | null): Point | null => {
    for (const detour of DETOURS) {
      const a = (angle + detour) * RAD;
      const p = { x: face.x + HANDLE_RADIUS_PX * Math.sin(a), y: face.y - HANDLE_RADIUS_PX * Math.cos(a) };
      if (free(p) && (!other || distance(p, other) >= HANDLE_PX)) return p;
    }
    return null;
  };
  const angle = markerAngle(pose, camera);
  const turn = place(angle, null);
  return { face, tail, turn, tilt: place(angle + 180, turn) };
}

/** What a touch at `p` is on: a handle before the probe, the probe before the rest of the scene. */
export function targetAt(p: Point, layout: ProbeLayout): SceneTarget {
  const on = (q: Point | null): boolean => q !== null && distance(p, q) <= TOUCH_RADIUS_PX;
  if (on(layout.turn) && (!on(layout.tilt) || distance(p, layout.turn!) <= distance(p, layout.tilt!))) return 'turn';
  if (on(layout.tilt)) return 'tilt';
  return distanceToSegment(p, layout.face, layout.tail) <= TOUCH_RADIUS_PX ? 'probe' : 'elsewhere';
}

/**
 * The skin point under a screen point, on the side of the chest the probe is
 * on. A point beside the chest gives the last one on the way there from `from`.
 */
export function skinUnder(camera: SceneCamera, skin: Skin, to: Point, from: Point, side: 'near' | 'far'): Vec3 | null {
  const at = (t: number): Vec3 | null => {
    const { origin, direction } = camera.ray(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    return skin.hit(origin, direction)?.[side] ?? null;
  };
  let best = at(1);
  if (best) return best;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    const p = at(mid);
    if (p) [best, lo] = [p, mid];
    else hi = mid;
  }
  return best;
}

/** The rotation vector (degrees) that leans the probe so that its tail follows a finger step on screen. */
export function leanFor(pose: ProbePose, camera: SceneCamera, dx: number, dy: number): Vec3 {
  const step = sub(scale(camera.right, dx), scale(camera.up, dy));
  return scale(cross(scale(pose.beam, -1), step), TILT_DEG_PER_PX);
}

/** Degrees from `a` to `b` round `centre`, clockwise on screen, −180..180; 0 too near the centre to tell. */
export function turnBetween(centre: Point, a: Point, b: Point): number {
  if (distance(a, centre) < 12 || distance(b, centre) < 12) return 0;
  const d = (Math.atan2(b.y - centre.y, b.x - centre.x) - Math.atan2(a.y - centre.y, a.x - centre.x)) / RAD;
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d;
}

export interface ProbeTouchHost {
  readonly scene: SceneView;
  readonly controls: ProbeControls;
  readonly skin: Skin;
  /** Whether the probe can be dragged now (`probeInReach`). */
  inReach(): boolean;
  /** Screen areas over the scene that take their own touches. */
  covers(): readonly HTMLElement[];
  /** The probe was grabbed. */
  onGrab(): void;
}

export interface ProbeTouch {
  /** Handles a drag step; `false` when it is the scene's (orbit). */
  drag(dx: number, dy: number, at: Point, down: Point): boolean;
  end(): void;
  /** Redraw the ring and handles, e.g. after what covers the scene changed. */
  draw(): void;
  /** Where the probe and its handles are now, CSS px of the scene element; `null` when out of reach. */
  layout(): ProbeLayout | null;
}

/** Adds the ring and handles over the scene and turns drags on them into calls of the controls' setters. */
export function mountProbeTouch(host: ProbeTouchHost): ProbeTouch {
  const { scene, controls, skin } = host;
  const node = (cls: string, text = ''): HTMLElement => {
    const e = document.createElement('div');
    e.className = cls;
    e.textContent = text;
    return e;
  };
  const ring = node('probe-ring');
  const turn = node('probe-handle', 'Turn');
  turn.dataset['handle'] = 'turn';
  const tilt = node('probe-handle', 'Tilt');
  tilt.dataset['handle'] = 'tilt';
  const hint = node('probe-hint', 'Drag the probe');
  const layer = node('probe-touch');
  // the sliders and buttons are the way to move the probe without touching the picture
  layer.setAttribute('aria-hidden', 'true');
  layer.append(ring, turn, tilt, hint);
  scene.element.append(layer);

  let drag: { target: SceneTarget; /** where the face should be on screen */ goal: Point; lean: Point; side: 'near' | 'far' } | null = null;

  const taken = (): Rect[] => {
    const o = scene.element.getBoundingClientRect();
    return host.covers().map((e) => {
      const b = e.getBoundingClientRect();
      return { x0: b.left - o.left, y0: b.top - o.top, x1: b.right - o.left, y1: b.bottom - o.top };
    });
  };
  const layout = (): ProbeLayout | null => {
    const camera = host.inReach() ? scene.camera() : null;
    return camera && layoutProbe(controls.pose(), camera, taken());
  };

  const put = (e: HTMLElement, p: Point | null): void => {
    e.hidden = p === null;
    if (p) e.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
  };
  const draw = (): void => {
    const l = layout();
    layer.hidden = l === null;
    if (!l) return;
    put(ring, l.face);
    put(turn, l.turn);
    // while it is dragged, the Tilt handle stays under the finger
    put(tilt, l.tilt && drag?.target === 'tilt' ? { x: l.tilt.x + drag.lean.x, y: l.tilt.y + drag.lean.y } : l.tilt);
    put(hint, { x: Math.min(Math.max(l.face.x, 64), (scene.camera()?.width ?? 0) - 64), y: l.face.y + (l.face.y > 120 ? -108 : 108) });
    if (drag) layer.dataset['drag'] = drag.target;
    else delete layer.dataset['drag'];
  };
  scene.onFrame(draw);

  return {
    layout,
    draw,
    drag(dx, dy, at, down) {
      const camera = scene.camera();
      if (!camera || !host.inReach()) return false;
      const pose = controls.pose();
      if (!drag) {
        const l = layoutProbe(pose, camera, taken());
        const seen = dot(skin.frame(pose.position).out, sub(camera.ray(l.face.x, l.face.y).origin, pose.position)) > 0;
        drag = { target: targetAt(down, l), goal: l.face, lean: { x: 0, y: 0 }, side: seen ? 'near' : 'far' };
        if (drag.target !== 'elsewhere') host.onGrab();
      }
      switch (SCENE_DRAGS[drag.target]) {
        case 'orbit':
          return false;
        case 'slide': {
          drag.goal = { x: drag.goal.x + dx, y: drag.goal.y + dy };
          const to = skinUnder(camera, skin, drag.goal, camera.project(pose.position), drag.side);
          if (to) controls.slideTo(to);
          return true;
        }
        case 'turn': {
          const from = { x: at.x - dx, y: at.y - dy };
          controls.turnBy(turnBetween(camera.project(pose.position), from, at) * turnSense(pose, camera));
          return true;
        }
        case 'tilt':
          drag.lean = { x: drag.lean.x + dx, y: drag.lean.y + dy };
          controls.leanBy(leanFor(pose, camera, dx, dy));
          return true;
      }
    },
    end() {
      drag = null;
      draw();
    },
  };
}
