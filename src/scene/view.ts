import { PerspectiveCamera, Raycaster, Vector2, Vector3, WebGLRenderer, type Mesh } from 'three';
import { buildHeartModel } from '../anatomy';
import { normalize, patientToThree, threeToPatient, type Part, type ProbePose, type SectorSettings, type Vec3 } from '../core';
import { createSceneContent, SEE_THROUGH, type SceneContent } from './content';
import { createScenePlayback, type ScenePlayback } from './playback';
import { DEMO_POSE } from './pose';

/** What the shell and tests see of the 3D scene. */
export interface SceneView {
  readonly element: HTMLElement;
  /** Orbit the camera by a drag of (dx, dy) CSS px (gesture map: drag on the 3D scene). */
  orbit(dx: number, dy: number): void;
  /** Zoom by a pinch ratio (> 1 = fingers apart = closer). */
  zoom(ratio: number): void;
  setPose(pose: ProbePose, sector?: SectorSettings): void;
  /** Draw now instead of at the next animation frame (benchmark, tests). */
  renderNow(): void;
  /** Counts from the last rendered frame; `null` without WebGL. */
  stats(): SceneStats | null;
  /** Scene content; `null` without WebGL. */
  readonly content: SceneContent | null;
  /** K1: plays the phases of the beat; draws when it shows one. `null` without WebGL. */
  readonly playback: ScenePlayback | null;
  /**
   * The part under a point, CSS px relative to the view (M1): the nearest
   * heart part along the ray; see-through context (chest, lungs, liver …)
   * only where the ray meets no heart part.
   */
  pick(x: number, y: number): string | undefined;
  setHighlight(partId: string | null): void;
  setColour(on: boolean): void;
  /**
   * Labels to show on the 3D view (M1): the echo image's labels at their
   * points on the scan plane. In a view narrower than `FULL_LABELS_MIN_PX`
   * (the inset) only the highlighted part's label is shown.
   */
  setLabels(labels: readonly SceneLabel[], highlight: string | null): void;
  /** Labels shown now, by part id (tests). */
  shownLabels(): string[];
  /** The camera of the last drawn frame, for what is placed over the scene and touched there (H1); `null` before it. */
  camera(): SceneCamera | null;
  /** Called after every drawn frame. */
  onFrame(listener: () => void): void;
}

/** A drawn frame's camera: patient frame (mm, unit vectors) on one side, CSS px of the view on the other. */
export interface SceneCamera {
  readonly width: number;
  readonly height: number;
  readonly right: Vec3;
  readonly up: Vec3;
  /** Towards the viewer. */
  readonly back: Vec3;
  project(p: Vec3): { x: number; y: number };
  ray(x: number, y: number): { origin: Vec3; direction: Vec3 };
}

export interface SceneLabel {
  readonly partId: string;
  readonly label: string;
  /** Patient frame, mm. */
  readonly point: Vec3;
  /** Its place is kept free, but it is not named now (R2). */
  readonly absent?: boolean;
}

/** Views narrower than this (CSS px) show only the highlighted label. */
export const FULL_LABELS_MIN_PX = 220;

export interface SceneStats {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly frames: number;
}

export const ORBIT_RAD_PER_PX = 0.01;
export const ELEVATION_LIMIT = 1.4;
export const DISTANCE_RANGE = Object.freeze({ min: 200, max: 1400, start: 620 });

/**
 * The app's 3D scene (plan step B2): chest and heart from A1, the probe glyph
 * and the scan-sector fan at `DEMO_POSE` until presets and controls set the
 * pose. Renders on demand, at most once per animation frame. Without WebGL it
 * shows a note instead of failing the shell.
 */
export function mountScene(initialPose: ProbePose = DEMO_POSE, rest: readonly Part[] = buildHeartModel()): SceneView {
  const host = document.createElement('div');
  host.className = 'view-canvas';
  host.dataset['content'] = 'scene';
  host.setAttribute('aria-label', '3D heart with probe and scan sector');

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    host.textContent = '3D view needs WebGL';
    host.classList.add('no-webgl');
    return {
      element: host,
      orbit: () => {},
      zoom: () => {},
      setPose: () => {},
      renderNow: () => {},
      stats: () => null,
      content: null,
      playback: null,
      pick: () => undefined,
      setHighlight: () => {},
      setColour: () => {},
      setLabels: () => {},
      shownLabels: () => [],
      camera: () => null,
      onFrame: () => {},
    };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.info.autoReset = true;
  host.appendChild(renderer.domElement);
  const labelLayer = document.createElement('div');
  labelLayer.className = 'scene-labels';
  labelLayer.setAttribute('aria-hidden', 'true');
  host.appendChild(labelLayer);
  let labels: readonly SceneLabel[] = [];
  let labelHighlight: string | null = null;
  let shown: string[] = [];
  const frameListeners: (() => void)[] = [];

  const content = createSceneContent(rest, initialPose);
  const target = new Vector3(...content.focus);
  const camera = new PerspectiveCamera(40, 1, 5, 5000);
  // start in front of the patient, a little from the left and below
  let azimuth = 0.35;
  let elevation = 0.15;
  let distance: number = DISTANCE_RANGE.start;
  let frames = 0;
  let width = 0;
  let height = 0;

  const draw = (): void => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w === 0 || h === 0) return;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    camera.position.set(
      target.x + distance * Math.cos(elevation) * Math.sin(azimuth),
      target.y + distance * Math.sin(elevation),
      target.z + distance * Math.cos(elevation) * Math.cos(azimuth),
    );
    camera.lookAt(target);
    renderer.render(content.scene, camera);
    frames++;
    placeLabels();
    for (const l of frameListeners) l();
  };

  const placeLabels = (): void => {
    const full = width >= FULL_LABELS_MIN_PX;
    const want = full ? labels : labels.filter((l) => l.partId === labelHighlight);
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const nodes: HTMLElement[] = [];
    shown = [];
    camera.updateMatrixWorld();
    for (const l of want) {
      const v = new Vector3(...patientToThree(l.point)).project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const x = ((v.x + 1) / 2) * width;
      const y = ((1 - v.y) / 2) * height;
      const half = l.label.length * 3.2 + 3;
      const box = { x0: x - half, y0: y - 8, x1: x + half, y1: y + 8 };
      if (box.x0 < 0 || box.x1 > width || box.y0 < 0 || box.y1 > height) continue;
      if (placed.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) continue;
      placed.push(box);
      if (l.absent) continue;
      shown.push(l.partId);
      const n = document.createElement('span');
      n.className = l.partId === labelHighlight ? 'scene-label hi' : 'scene-label';
      n.dataset['part'] = l.partId;
      n.textContent = l.label;
      n.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      nodes.push(n);
    }
    labelLayer.replaceChildren(...nodes);
  };

  const raycaster = new Raycaster();
  const pick = (x: number, y: number): string | undefined => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w === 0 || h === 0) return undefined;
    if (w !== width || h !== height) draw();
    raycaster.setFromCamera(new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), camera);
    content.patient.updateMatrixWorld();
    // hidden cavities are not hit, except the highlighted one (shown on top)
    const hits = raycaster.intersectObjects([...content.parts.values()].filter((m: Mesh) => m.visible), false);
    const id = (m: { object: { name: string } }): string => m.object.name;
    const hi = content.highlight();
    const onTop = hits.find((m) => id(m) === hi);
    if (onTop) return hi!;
    // the heart, then fluid (always inside other see-through parts), then what is round them
    return (hits.find((m) => SEE_THROUGH[id(m)] === undefined) ?? hits.find((m) => m.object.userData['kind'] === 'fluid') ?? hits.find((m) => id(m) !== 'chest') ?? hits[0])
      ?.object.name;
  };

  const toPatient = (v: Vector3): Vec3 => threeToPatient([v.x, v.y, v.z]);
  const cameraNow = (): SceneCamera | null => {
    if (frames === 0) return null;
    const [right, up, back] = [new Vector3(), new Vector3(), new Vector3()];
    camera.matrixWorld.extractBasis(right, up, back);
    return {
      width,
      height,
      right: normalize(toPatient(right)),
      up: normalize(toPatient(up)),
      back: normalize(toPatient(back)),
      project(p) {
        const v = new Vector3(...patientToThree(p)).project(camera);
        return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
      },
      ray(x, y) {
        const to = new Vector3((x / width) * 2 - 1, 1 - (y / height) * 2, 0.5).unproject(camera).sub(camera.position);
        return { origin: toPatient(camera.position), direction: normalize(toPatient(to)) };
      },
    };
  };

  let queued = 0;
  const request = (): void => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      draw();
    });
  };
  new ResizeObserver(request).observe(host);

  const phases = createScenePlayback(content);
  const playback: ScenePlayback = {
    ...phases,
    show(i) {
      if (phases.shown() === i) return true; // nothing new to draw
      const there = phases.show(i);
      if (there) request();
      return there;
    },
    clear() {
      phases.clear();
      request();
    },
  };

  return {
    element: host,
    content,
    playback,
    orbit(dx, dy) {
      azimuth -= dx * ORBIT_RAD_PER_PX;
      elevation = Math.max(-ELEVATION_LIMIT, Math.min(ELEVATION_LIMIT, elevation + dy * ORBIT_RAD_PER_PX));
      request();
    },
    zoom(ratio) {
      if (!(ratio > 0)) return;
      distance = Math.max(DISTANCE_RANGE.min, Math.min(DISTANCE_RANGE.max, distance / ratio));
      request();
    },
    setPose(pose, sector) {
      content.setPose(pose, sector);
      request();
    },
    renderNow: draw,
    pick,
    setHighlight(partId) {
      content.setHighlight(partId);
      request();
    },
    setColour(on) {
      content.setColour(on);
      request();
    },
    setLabels(next, highlight) {
      labels = next;
      labelHighlight = highlight;
      // labels are DOM over the canvas: re-place them with the last frame's camera, no WebGL render
      if (width > 0 && height > 0) placeLabels();
      else request();
    },
    shownLabels: () => [...shown],
    camera: cameraNow,
    onFrame: (listener) => void frameListeners.push(listener),
    stats: () => ({
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      frames,
    }),
  };
}
