import { viewAction, type Content, type Slot } from './gestures';
import { bindPointer } from './pointer';
import { DEMO_POSE, mountScene, type SceneView } from '../scene';
import { mountEcho, type EchoView } from '../slice';

/**
 * The phone-first app shell, laid out like AngioView: toggle rows on top, a
 * main view with a small inset in its corner, and a controls panel with large
 * angle readouts, a horizontal and a vertical slider. The echo image (B3) and
 * 3D scene (B2) fill the views; ids below are the contract with later steps.
 */

const PRESETS = ['PLAX', 'PSAX', 'A4C', 'A2C', 'SC4C', 'SSN'] as const;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function toggleRow(label: string, name: string, options: readonly string[], selected: string): HTMLElement {
  const group = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  for (const opt of options) {
    const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(opt === selected), 'data-value': opt }, opt);
    b.addEventListener('click', () => {
      for (const o of group.querySelectorAll('button')) o.setAttribute('aria-checked', String(o === b));
      group.dispatchEvent(new CustomEvent('change', { detail: { name, value: opt }, bubbles: true }));
    });
    group.append(b);
  }
  return el('div', { class: 'toggle-row', 'data-row': name }, el('span', { class: 'row-label' }, label), group);
}

export interface Shell {
  /** Which content is in the main view now. */
  mainContent(): Content;
  swap(): void;
  /** The 3D scene (B2). Its `setPose` also moves the echo image: one call drives both views. */
  readonly scene: SceneView;
  /** The 2D echo image (B3). */
  readonly echo: EchoView;
}

export function mountShell(root: HTMLElement): Shell {
  const toggles = el(
    'header',
    { id: 'toggles', 'data-region': 'toggles' },
    toggleRow('View', 'view', PRESETS, 'PLAX'),
    toggleRow('Labels', 'labels', ['On', 'Off'], 'On'),
    toggleRow('Color', 'color', ['On', 'Off'], 'On'),
  );

  const main = el('section', { id: 'view-main', class: 'view-slot', 'data-region': 'main', 'data-slot': 'main' });
  const inset = el('section', { id: 'view-inset', class: 'view-slot', 'data-region': 'inset', 'data-slot': 'inset' });
  const viewArea = el('div', { id: 'view-area' }, main, inset);

  const echoView = mountEcho(DEMO_POSE);
  const scene3d = mountScene(DEMO_POSE);
  const scene: SceneView = {
    ...scene3d,
    setPose(pose, sector) {
      scene3d.setPose(pose, sector);
      echoView.setPose(pose, sector);
    },
  };
  const echo = echoView.element;
  main.append(echo);
  inset.append(scene.element);
  toggles.addEventListener('change', (e) => {
    const { name, value } = (e as CustomEvent<{ name: string; value: string }>).detail;
    if (name === 'labels') echoView.setOptions({ labels: value === 'On' });
    if (name === 'color') echoView.setOptions({ colour: value === 'On' });
  });

  const slotOf = (node: HTMLElement): Slot => (node.parentElement === main ? 'main' : 'inset');
  let content: Content = 'echo';
  const swap = (): void => {
    const inMain = main.firstElementChild;
    const inInset = inset.firstElementChild;
    if (!inMain || !inInset) return;
    main.append(inInset);
    inset.append(inMain);
    content = content === 'echo' ? 'scene' : 'echo';
    viewArea.dataset['main'] = content;
  };
  viewArea.dataset['main'] = content;

  const wire = (node: HTMLElement, kind: Content): void => {
    bindPointer(node, {
      onTap() {
        const a = viewAction(slotOf(node), kind, 'tap');
        if (a === 'swap') swap();
        // 'highlight' arrives with M1.
      },
      onDrag(dx, dy) {
        if (viewAction(slotOf(node), kind, 'drag') === 'orbit') scene.orbit(dx, dy);
      },
      onPinch(ratio) {
        if (viewAction(slotOf(node), kind, 'pinch') === 'zoom') scene.zoom(ratio);
      },
    });
  };
  wire(echo, 'echo');
  wire(scene.element, 'scene');

  const readout = (id: string, label: string): HTMLElement =>
    el('div', { class: 'readout' }, el('span', { class: 'readout-label' }, label), el('output', { id, class: 'readout-value' }, '0°'));
  const rotation = el('input', {
    id: 'slider-rotation', type: 'range', min: '-180', max: '180', step: '1', value: '0', 'aria-label': 'Rotation',
  });
  const tilt = el('input', {
    id: 'slider-tilt', type: 'range', min: '-60', max: '60', step: '1', value: '0', 'aria-label': 'Tilt', class: 'vertical',
  });
  const controls = el(
    'section',
    { id: 'controls', 'data-region': 'controls' },
    el(
      'div',
      { class: 'controls-main' },
      el('div', { class: 'readouts' }, readout('readout-rotation', 'Rotation'), readout('readout-tilt', 'Tilt')),
      el('div', { class: 'nearest' }, el('span', { class: 'readout-label' }, 'Nearest view'), el('strong', { id: 'nearest-view' }, 'PLAX')),
      rotation,
    ),
    el('div', { class: 'tilt-wrap' }, tilt),
  );
  const bindReadout = (input: HTMLInputElement, outId: string): void => {
    const out = controls.querySelector<HTMLOutputElement>(`#${outId}`);
    input.addEventListener('input', () => {
      if (out) out.value = `${input.value}°`;
    });
  };
  bindReadout(rotation, 'readout-rotation');
  bindReadout(tilt, 'readout-tilt');

  const footer = el('footer', { id: 'disclaimer' }, 'Educational aid only. Not for clinical use.');

  root.replaceChildren(toggles, viewArea, controls, footer);
  return { mainContent: () => content, swap, scene, echo: echoView };
}
