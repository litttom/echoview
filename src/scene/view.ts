import { PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { buildHeartModel } from '../anatomy';
import type { ProbePose, SectorSettings } from '../core';
import { createSceneContent, type SceneContent } from './content';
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
}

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
export function mountScene(initialPose: ProbePose = DEMO_POSE): SceneView {
  const host = document.createElement('div');
  host.className = 'view-canvas';
  host.dataset['content'] = 'scene';
  host.setAttribute('aria-label', '3D heart with probe and scan sector');

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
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
    };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.info.autoReset = true;
  host.appendChild(renderer.domElement);

  const content = createSceneContent(buildHeartModel(), initialPose);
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

  return {
    element: host,
    content,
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
    stats: () => ({
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      frames,
    }),
  };
}
