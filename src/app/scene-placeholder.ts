import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { PATIENT_TO_THREE_MATRIX } from '../core';

export interface ScenePlaceholder {
  readonly element: HTMLElement;
  orbit(dx: number, dy: number): void;
  zoom(ratio: number): void;
}

/**
 * Placeholder for the 3D scene (B2 replaces it): a sphere standing in for the
 * heart inside a patient-frame group, rendered on demand. If WebGL is not
 * available it shows a note instead of failing the shell.
 */
export function createScenePlaceholder(): ScenePlaceholder {
  const host = document.createElement('div');
  host.className = 'view-canvas';
  host.dataset['content'] = 'scene';
  host.setAttribute('aria-label', '3D heart (placeholder)');

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    host.textContent = '3D view needs WebGL';
    host.classList.add('no-webgl');
    return { element: host, orbit: () => {}, zoom: () => {} };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  const patient = new Group();
  patient.matrixAutoUpdate = false;
  patient.matrix.fromArray(PATIENT_TO_THREE_MATRIX as number[]);
  scene.add(patient);
  const heart = new Mesh(
    new SphereGeometry(50, 24, 16),
    new MeshStandardMaterial({ color: 0xb03a48, roughness: 0.6 }),
  );
  heart.position.set(20, 60, 60); // patient mm: a little left, posterior, superior of the origin
  patient.add(heart);
  scene.add(new HemisphereLight(0xffffff, 0x404050, 1.2));
  const sun = new DirectionalLight(0xffffff, 1.5);
  sun.position.set(100, 200, 300);
  scene.add(sun);

  const target = new Vector3();
  heart.getWorldPosition(target);
  const camera = new PerspectiveCamera(40, 1, 1, 5000);
  let azimuth = 0;
  let elevation = 0.2;
  let distance = 400;

  const render = (): void => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.set(
      target.x + distance * Math.cos(elevation) * Math.sin(azimuth),
      target.y + distance * Math.sin(elevation),
      target.z + distance * Math.cos(elevation) * Math.cos(azimuth),
    );
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };
  new ResizeObserver(render).observe(host);

  return {
    element: host,
    orbit(dx, dy) {
      azimuth -= dx * 0.01;
      elevation = Math.max(-1.4, Math.min(1.4, elevation + dy * 0.01));
      render();
    },
    zoom(ratio) {
      distance = Math.max(150, Math.min(1200, distance / ratio));
      render();
    },
  };
}
