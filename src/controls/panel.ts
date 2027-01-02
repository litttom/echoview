import type { ProbePose, Vec3 } from '../core';
import type { EchoWindow, ViewId } from '../views';
import { RANGES, reach, WINDOW_SHORT, type ControlPreset, type ControlState, type ProbeControlModel } from './model';
import { nearestText, nearestView } from './nearest';

/**
 * The controls panel (plan step B4), laid out like AngioView's LAO/CRA panel:
 * large Rotation / Tilt / Angle readouts, the window buttons, the nearest
 * standard view, a horizontal rotation slider and a vertical tilt slider.
 *
 * Gesture map (plan §3 B1, `PANEL_GESTURES.controls`): taps on buttons, drags
 * only on the two sliders. Element ids are the contract with the shell tests:
 * `#controls`, `#slider-rotation`, `#slider-tilt`, `#readout-rotation`,
 * `#readout-tilt`, `#readout-rock`, `#nearest-view`, `#nearest-off`,
 * `[data-window]` buttons, `#rock-minus`, `#rock-plus`, and in a case
 * `#tilt-minus`, `#tilt-plus`.
 */

export interface ProbeControls {
  readonly element: HTMLElement;
  pose(): ProbePose;
  state(): ControlState;
  /** Jump to a standard view (the view presets row, M1). */
  setPreset(id: ViewId): void;
  /** Slide the probe to a window, as its button does. */
  setWindow(w: EchoWindow): void;
  /** P4: how far off its standard view the probe lands at a window, with buttons for small steps of tilt; `null`: on it, without them. */
  setLanding(at: ((w: EchoWindow) => { readonly rotationDeg: number; readonly tiltDeg: number }) | null): void;
  /** Slide, turn or lean the probe by touch (H1); see `ProbeControlModel`. */
  slideTo(to: Vec3): void;
  turnBy(deg: number): void;
  leanBy(turn: Vec3): void;
  /** Called after every change of pose, with the new pose. Returns an unsubscribe function. */
  onChange(listener: (pose: ProbePose, state: ControlState) => void): () => void;
}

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

const deg = (v: number): string => `${v}°`;

export function createProbeControls(model: ProbeControlModel, presets: readonly ControlPreset[]): ProbeControls {
  const readout = (id: string, label: string): HTMLElement =>
    el('div', { class: 'readout' }, el('span', { class: 'readout-label' }, label), el('output', { id, class: 'readout-value' }, '0°'));
  const outRotation = readout('readout-rotation', 'Rotation');
  const outTilt = readout('readout-tilt', 'Tilt');
  const outRock = readout('readout-rock', 'Angle');

  const range = (id: string, label: string, r: { min: number; max: number; step: number }, cls?: string): HTMLInputElement =>
    el('input', {
      id, type: 'range', min: String(r.min), max: String(r.max), step: String(r.step), value: '0', 'aria-label': label,
      ...(cls ? { class: cls } : {}),
    });
  const rotation = range('slider-rotation', 'Rotation', RANGES.rotation);
  const tilt = range('slider-tilt', 'Tilt', RANGES.tilt, 'vertical');

  let landing: Parameters<ProbeControls['setLanding']>[0] = null;
  const toWindow = (w: EchoWindow): void => {
    model.setWindow(w);
    if (landing) {
      const off = landing(w);
      model.setRotation(model.state().rotationDeg + off.rotationDeg);
      model.setTilt(model.state().tiltDeg + off.tiltDeg);
    }
    update();
  };

  const windows = el('div', { class: 'seg windows', role: 'radiogroup', 'aria-label': 'Window' });
  const windowButtons = new Map<EchoWindow, HTMLButtonElement>();
  for (const w of model.windows()) {
    const b = el('button', { type: 'button', role: 'radio', 'data-window': w, 'aria-label': `${w} window` }, WINDOW_SHORT[w]);
    b.addEventListener('click', () => {
      toWindow(w);
    });
    windowButtons.set(w, b);
    windows.append(b);
  }

  const rockMinus = el('button', { type: 'button', id: 'rock-minus', class: 'step', 'aria-label': 'Angle towards the non-marker side' }, '−');
  const rockPlus = el('button', { type: 'button', id: 'rock-plus', class: 'step', 'aria-label': 'Angle towards the marker side' }, '+');
  rockMinus.addEventListener('click', () => {
    model.stepRock(-1);
    update();
  });
  rockPlus.addEventListener('click', () => {
    model.stepRock(1);
    update();
  });

  // M1: a degree at a time, for the case quiz: some of its views leave a finger on the slider little room
  const tiltStep = (by: 1 | -1, name: string): HTMLButtonElement => {
    const b = el('button', { type: 'button', id: by > 0 ? 'tilt-plus' : 'tilt-minus', class: 'step', 'aria-label': name }, by > 0 ? '+' : '−');
    b.addEventListener('click', () => {
      model.setTilt(Math.round(model.state().tiltDeg) + by);
      update();
    });
    return b;
  };

  const tiltSteps = el('span', { class: 'tilt-steps', role: 'group', 'aria-label': 'Tilt' }, tiltStep(-1, 'Tilt one degree down'), tiltStep(1, 'Tilt one degree up'));
  const rockSteps = el('span', { class: 'rock-steps', role: 'group', 'aria-label': 'Angle' }, rockMinus, rockPlus);

  const nearestName = el('strong', { id: 'nearest-view' }, '');
  const nearestOff = el('span', { id: 'nearest-off', class: 'nearest-off' }, '');
  const nearest = el(
    'div',
    { class: 'nearest' },
    el('span', { class: 'readout-label' }, 'Nearest'),
    nearestName,
    nearestOff,
    rockSteps,
  );

  rotation.addEventListener('input', () => {
    model.setRotation(Number(rotation.value));
    update();
  });
  tilt.addEventListener('input', () => {
    model.setTilt(Number(tilt.value));
    update();
  });

  const element = el(
    'section',
    { id: 'controls', 'data-region': 'controls' },
    el(
      'div',
      { class: 'controls-main' },
      el('div', { class: 'readouts' }, outRotation, outTilt, outRock),
      windows,
      nearest,
      rotation,
    ),
    el('div', { class: 'tilt-wrap' }, tilt),
  );

  const listeners = new Set<(pose: ProbePose, state: ControlState) => void>();
  const setOut = (box: HTMLElement, v: number): void => {
    const o = box.querySelector('output');
    if (o) o.value = deg(Math.round(v));
  };
  function update(): void {
    const s = model.state();
    // Sliders show the state (rounded, clamped and wrapped values).
    rotation.value = String(s.rotationDeg);
    // touch can lean the probe past the slider's usual ends: they move out to it
    const tiltReach = reach(RANGES.tilt, s.tiltDeg);
    tilt.min = String(tiltReach.min);
    tilt.max = String(tiltReach.max);
    tilt.value = String(s.tiltDeg);
    setOut(outRotation, s.rotationDeg);
    setOut(outTilt, s.tiltDeg);
    setOut(outRock, s.rockDeg);
    for (const [w, b] of windowButtons) b.setAttribute('aria-checked', String(w === s.window));
    rockMinus.disabled = s.rockDeg <= RANGES.rock.min;
    rockPlus.disabled = s.rockDeg >= RANGES.rock.max;
    const n = nearestText(nearestView(model.pose(), presets));
    nearestName.textContent = n.name;
    nearestOff.textContent = n.off;
    const pose = model.pose();
    for (const l of listeners) l(pose, s);
  }
  update();
  const moved = (did: boolean): void => {
    if (did) update();
  };

  return {
    element,
    pose: () => model.pose(),
    state: () => model.state(),
    setPreset(id) {
      model.setPreset(id);
      update();
    },
    setWindow: toWindow,
    setLanding(at) {
      landing = at;
      if (at) rockSteps.before(tiltSteps);
      else tiltSteps.remove();
    },
    slideTo: (to) => moved(model.slideTo(to)),
    turnBy: (deg) => moved(model.turnBy(deg)),
    leanBy: (turn) => moved(model.leanBy(turn)),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
