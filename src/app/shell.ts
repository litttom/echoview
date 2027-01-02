import { DEFAULT_SECTOR, type Conditions, type SectorSettings } from '../core';
import { viewAction, type Content, type Slot } from './gestures';
import { bindPointer } from './pointer';
import { mountScene, type SceneView } from '../scene';
import { createHeartSource, mountEcho, type EchoView, type HeartSource } from '../slice';
import { createProbeControls, createSkin, ProbeControlModel, type ProbeControls } from '../controls';
import { viewPresets, type ViewId } from '../views';
import { STATE_PARTS, buildHeartModel } from '../anatomy';
import { nextHighlight, selectedView, viewButtons, type ViewButton } from './linking';
import { CASE_SECTOR, landings, quizData } from '../quiz';
import { createQuizPanel, type QuizPanel } from './quiz';
import { createCasePanel, type CasePanel } from './case';
import { createCaseStage, type CaseStage } from './case-stage';
import { createNotesSheet } from './notes';
import { createBeat, type Beat } from './beat';
import { INITIAL_DISPLAY, answerOpen, createDisplay, echoOptions, heartbeat, namedHighlight, probeInReach, type DisplayState } from './display';
import { mountProbeTouch, type ProbeTouch } from './probe-touch';

/**
 * The phone-first app shell, laid out like AngioView: toggle rows on top, a
 * main view with a small inset in its corner, and a controls panel with large
 * angle readouts, a horizontal and a vertical slider (B4, `src/controls`). The
 * echo image (B3) and 3D scene (B2) fill the views; ids below are the contract
 * with later steps. What is shown is `./display`'s state: input calls its
 * setters, and one listener in `mountShell` draws every change.
 */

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

/** An On/Off row; `select` shows which one is chosen. */
function toggleRow(label: string, name: string, onSelect: (on: boolean) => void): { row: HTMLElement; select(on: boolean): void } {
  const group = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const buttons = [true, false].map((on) => {
    const text = on ? 'On' : 'Off';
    const button = el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-value': text }, text);
    button.addEventListener('click', () => onSelect(on));
    group.append(button);
    return { on, button };
  });
  return {
    row: el('div', { class: 'toggle-row', 'data-row': name }, el('span', { class: 'row-label' }, label), group),
    select(chosen) {
      for (const { on, button } of buttons) button.setAttribute('aria-checked', String(on === chosen));
    },
  };
}

/** The top View row (M1): one button per preset, in exam order, two rows of six. */
function viewRow(buttons: readonly ViewButton[], onSelect: (id: ViewId) => void): {
  row: HTMLElement;
  select(id: ViewId | null): void;
} {
  const group = el('div', { class: 'seg seg-grid', role: 'radiogroup', 'aria-label': 'View' });
  const byId = new Map<ViewId, HTMLButtonElement>();
  for (const b of buttons) {
    const btn = el(
      'button',
      { type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': b.name, 'data-value': b.text, 'data-preset': b.id },
      b.text,
    );
    btn.addEventListener('click', () => onSelect(b.id));
    byId.set(b.id, btn);
    group.append(btn);
  }
  const row = el('div', { class: 'toggle-row', 'data-row': 'view' }, el('span', { class: 'row-label' }, 'View'), group);
  return {
    row,
    select(id) {
      for (const [k, btn] of byId) btn.setAttribute('aria-checked', String(k === id));
    },
  };
}

export interface Shell {
  /** Which content is in the main view now. */
  mainContent(): Content;
  swap(): void;
  /** The 3D scene (B2). Its `setPose` also moves the echo image: one call drives both views. */
  readonly scene: SceneView;
  /** The 2D echo image (B3). */
  readonly echo: EchoView;
  /** Slices and moving meshes for both views, from one builder (K1). */
  readonly source: HeartSource;
  /** The beating heart in both views (R2). */
  readonly beat: Beat;
  /** The probe controls (B4); their pose drives the scene. */
  readonly controls: ProbeControls;
  /** Moving the probe by touch in the 3D view (H1). */
  readonly probeTouch: ProbeTouch;
  /** The structure highlighted in both views (M1), or `null`. */
  highlight(): string | null;
  setHighlight(partId: string | null): void;
  /** The quiz (Q1): in the controls panel's place while it runs. */
  readonly quiz: QuizPanel;
  /** The case quiz and its images (P4). */
  readonly cases: CasePanel;
  readonly caseStage: CaseStage;
}

export interface ShellOptions {
  /** The heart that beats; normal when left out. */
  readonly conditions?: Conditions;
  /** Whether it plays at first; when left out, unless less motion is asked for. */
  readonly playing?: boolean;
}

export function mountShell(root: HTMLElement, options: ShellOptions = {}): Shell {
  // someone who asked for less motion gets a still heart, and can still play it
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const display = createDisplay({ ...INITIAL_DISPLAY, playing: options.playing ?? !lessMotion.matches });
  // the rest heart: the presets, the skin, the quiz and the still 3D scene belong to it; what moves comes from `source`
  const rest = buildHeartModel();
  const source = createHeartSource({ rest });
  const presets = viewPresets(rest);
  const skin = createSkin(rest.find((p) => p.id === 'chest')!.mesh);
  const controls = createProbeControls(new ProbeControlModel(presets, 'plax', skin), presets);
  const views = viewRow(viewButtons(presets), (id) => controls.setPreset(id));
  const labels = toggleRow('Labels', 'labels', display.setLabels);
  const colour = toggleRow('Color', 'color', display.setColour);
  const look = toggleRow('Scan look', 'look', display.setLook);
  const toggles = el(
    'header',
    { id: 'toggles', 'data-region': 'toggles' },
    views.row,
    el('div', { class: 'toggle-pair' }, labels.row, colour.row, look.row),
  );

  const main = el('section', { id: 'view-main', class: 'view-slot', 'data-region': 'main', 'data-slot': 'main' });
  const inset = el('section', { id: 'view-inset', class: 'view-slot', 'data-region': 'inset', 'data-slot': 'inset' });
  const swatch = el('span', { class: 'swatch' });
  const captionName = el('strong', { id: 'highlight-name' });
  const caption = el(
    'div',
    { id: 'highlight-caption', role: 'status', 'aria-live': 'polite', hidden: '' },
    swatch,
    captionName,
    el('span', { class: 'hint' }, 'tap again to clear'),
  );
  const quizOpen = el('button', { type: 'button', id: 'quiz-open', 'aria-label': 'Start a quiz' }, 'Quiz');
  const caseOpen = el('button', { type: 'button', id: 'case-open', 'aria-label': 'Scan a patient: the case quiz' }, 'Cases');
  const notes = createNotesSheet();
  const notesOpen = el('button', { type: 'button', id: 'notes-open', 'aria-haspopup': 'dialog' }, "What's new");
  notesOpen.addEventListener('click', () => notes.open());
  const beatToggle = el('button', { type: 'button', id: 'beat-toggle' });
  beatToggle.addEventListener('click', () => display.setPlaying(!display.state().playing));
  lessMotion.addEventListener('change', () => {
    if (lessMotion.matches) display.setPlaying(false);
  });
  const insetHint = el('div', { id: 'inset-hint', 'aria-hidden': 'true' }, 'Tap to move the probe');
  // the echo image's own notice advises moving the probe, which a quiz does not offer: this one covers it there
  const failedNote = el('p', { id: 'echo-failed', hidden: '' }, 'This image could not be drawn.');
  const drawingNote = el('p', { id: 'echo-drawing', role: 'status' }, 'Drawing the echo image…');
  // P4: the normal heart beside the case's, in its explanation
  const beside = el('section', { id: 'view-normal', class: 'view-slot', 'aria-label': 'Normal heart', hidden: '' }, el('div', { class: 'case-tag' }, 'Normal heart'));
  const viewArea = el('div', { id: 'view-area' }, main, beside, failedNote, drawingNote, inset, insetHint, caption, quizOpen, caseOpen, beatToggle, notesOpen);

  const echoView = mountEcho(controls.pose(), source);
  const scene3d = mountScene(controls.pose(), rest);
  insetHint.hidden = scene3d.content === null; // without WebGL there is no probe to move
  void echoView.settled().then(() => drawingNote.remove());
  /** How deep and wide the images are; a pose without a sector keeps it. */
  let sectorNow = DEFAULT_SECTOR;
  const scene: SceneView = {
    ...scene3d,
    setPose(pose, sector) {
      sectorNow = sector ?? sectorNow;
      scene3d.setPose(pose, sector);
      echoView.setPose(pose, sector);
    },
  };
  const echo = echoView.element;

  // Labels: the 3D view names what the echo image names, at the same points of the scan plane.
  const syncLabels = (): void => {
    const state = display.state();
    // Q1: while a quiz question is open, nothing on screen may name the answer
    if (answerOpen(state)) {
      scene3d.setLabels([], null);
      return;
    }
    const highlighted = namedHighlight(state);
    const points = echoView.labelPoints().filter((l) => (l.partId === highlighted ? !l.absent : state.labels));
    const info = highlighted ? scene3d.content?.info(highlighted) : undefined;
    // a highlighted part the plane does not cut is named at its centre
    const extra =
      highlighted && info && !points.some((l) => l.partId === highlighted)
        ? [{ partId: highlighted, label: info.label, point: info.centre }]
        : [];
    scene3d.setLabels([...points, ...extra], highlighted);
  };
  echoView.onPaint(syncLabels);
  const syncFailed = (): void => {
    const covered = !['off', 'finding'].includes(display.state().quiz) && echoView.state().failed;
    failedNote.hidden = !covered;
    echo.toggleAttribute('data-covered', covered);
  };
  echoView.onPaint(syncFailed);

  const probeTouch = mountProbeTouch({
    scene,
    controls,
    skin,
    inReach: () => probeInReach(display.state()),
    covers: () => [inset, quizOpen, caseOpen, beatToggle, notesOpen, ...(caption.hidden ? [] : [caption])],
    onGrab: display.setProbeTouched,
  });

  const caseStage = createCaseStage({ echo: echoView, source, setPose: (pose) => scene.setPose(pose, CASE_SECTOR), main, beside });
  const beat = createBeat({ echo: echoView, scene, source }, options.conditions);
  const drawBeat = (state: DisplayState): void => {
    beatToggle.dataset['state'] = state.playing ? 'playing' : 'paused';
    beatToggle.setAttribute('aria-label', state.playing ? 'Pause the heartbeat' : 'Play the heartbeat');
    const now = heartbeat(state);
    if (now === 'still') beat.stop();
    else if (now === 'held') beat.pause();
    // the still image first: it is there sooner than the loop
    else void echoView.settled().then(() => {
      if (heartbeat(display.state()) === 'beats') beat.start();
    });
  };

  /** Name and colour of a part; one that exists only in some states may not have reached the 3D scene yet. */
  const nameOf = (partId: string): { label: string; colour: string } | undefined => scene3d.content?.info(partId) ?? STATE_PARTS.find((p) => p.id === partId);
  const drawCaption = (highlighted: string | null): void => {
    const info = highlighted ? nameOf(highlighted) : undefined;
    caption.hidden = highlighted === null;
    captionName.textContent = info?.label ?? highlighted ?? '';
    swatch.style.background = info?.colour ?? 'transparent';
  };

  // The one place that draws the display state; `before` is null for the first drawing.
  const draw = (state: DisplayState, before: DisplayState | null): void => {
    const changed = (...keys: (keyof DisplayState)[]): boolean => before === null || keys.some((k) => state[k] !== before[k]);
    if (changed('labels')) labels.select(state.labels);
    if (changed('colour')) {
      colour.select(state.colour);
      scene3d.setColour(state.colour);
    }
    if (changed('look')) look.select(state.look);
    if (changed('view')) views.select(state.view);
    if (changed('main')) {
      const echoInMain = state.main === 'echo';
      main.append(...(echoInMain ? [echoView.under, echo] : [scene.element]));
      inset.append(...(echoInMain ? [scene.element] : [echoView.under, echo]));
      viewArea.dataset['main'] = state.main;
    }
    if (changed('quiz')) {
      if (state.quiz === 'off') delete root.dataset['quiz'];
      else root.dataset['quiz'] = state.quiz;
      syncFailed();
    }
    if (changed('playing', 'quiz')) drawBeat(state);
    if (changed('playing')) caseStage.setPlaying(state.playing);
    if (changed('probeTouched')) viewArea.toggleAttribute('data-probe-touched', state.probeTouched);
    if (changed('highlight')) {
      scene3d.setHighlight(namedHighlight(state));
      drawCaption(namedHighlight(state));
    }
    if (changed('main', 'quiz', 'probeTouched', 'highlight')) probeTouch.draw();
    if (changed('labels', 'colour', 'look', 'highlight', 'quiz')) {
      echoView.setOptions(echoOptions(state));
      syncLabels();
    }
  };
  draw(display.state(), null);
  display.onChange(draw);

  /** Highlights a structure of the model in both views; an unknown one clears the highlight. */
  const setHighlight = (partId: string | null): void => {
    const known = partId && (!scene3d.content || nameOf(partId));
    display.setHighlight(known ? partId : null);
  };
  const swap = (): void => display.setMain(display.state().main === 'echo' ? 'scene' : 'echo');
  const slotOf = (kind: Content): Slot => (display.state().main === kind ? 'main' : 'inset');

  // x, y: element-local CSS px (bindPointer)
  const pickAt = (kind: Content, x: number, y: number): string | undefined =>
    kind === 'echo' ? echoView.pick(x, y)?.partId : scene3d.pick(x, y);

  const wire = (node: HTMLElement, kind: Content): void => {
    bindPointer(node, {
      onTap(x, y) {
        if (cases.running()) {
          // the probe is moved in the 3D view: the small picture brings it up; no tap names anything
          if (display.state().quiz === 'finding' && slotOf(kind) === 'inset') swap();
          return;
        }
        if (display.state().quiz !== 'off') {
          // in a quiz, a tap on the echo image only answers a tap question, on the image of that question
          const hit = kind === 'echo' && quiz.wantsTap() ? echoView.planeAt(x, y) : undefined;
          if (hit && hit.pose === quizPose) quiz.tap(hit);
          return;
        }
        const a = viewAction(slotOf(kind), kind, 'tap');
        if (a === 'swap') swap();
        if (a === 'highlight') setHighlight(nextHighlight(namedHighlight(display.state()), pickAt(kind, x, y)));
      },
      onDrag(dx, dy, at, down) {
        if (kind === 'scene' && probeTouch.drag(dx, dy, at, down)) return;
        if (viewAction(slotOf(kind), kind, 'drag') === 'orbit') scene.orbit(dx, dy);
      },
      onDragEnd() {
        if (kind === 'scene') probeTouch.end();
      },
      onPinch(ratio) {
        if (viewAction(slotOf(kind), kind, 'pinch') === 'zoom') scene.zoom(ratio);
      },
    });
  };
  wire(echo, 'echo');
  wire(scene.element, 'scene');

  const follow = (pose: ReturnType<ProbeControls['pose']>): void => {
    scene.setPose(pose, cases.running() ? CASE_SECTOR : undefined);
    display.setView(selectedView(pose, presets));
  };

  // Q1 quiz: the deck comes from the presets and part labels only (src/quiz)
  // the pose a tap question was drawn at: a tap on any other image does not answer it
  let quizPose: ReturnType<ProbeControls['pose']> | null = null;
  const quiz = createQuizPanel(quizData(rest, presets), {
    async showView(id) {
      display.setMain('echo');
      quizPose = null;
      controls.setPreset(id);
      await echoView.settled();
      const shown = echoView.state();
      quizPose = shown.pose;
      return !shown.failed;
    },
    highlight(partId, named) {
      if (named) setHighlight(partId);
      else display.setHighlight(partId, false);
    },
    setPhase: display.setQuiz,
  });
  quizOpen.addEventListener('click', () => {
    const seed = Number(new URLSearchParams(location.search).get('seed'));
    void quiz.start(Number.isInteger(seed) && seed > 0 ? seed : undefined);
  });

  // P4 case quiz: the hidden heart is on the echo image only
  let posed = (): void => {};
  let sectorBefore: SectorSettings | null = null; // the app's own, while a case is on
  const cases = createCasePanel({
    setPhase(phase) {
      root.dataset['case'] = '';
      if (phase === 'asking') display.setMain('echo');
      display.setQuiz(phase);
    },
    show(condition) {
      sectorBefore ??= sectorNow;
      root.removeAttribute('data-held');
      display.setHighlight(null);
      display.setMain('echo');
      caseStage.show(condition.conditions);
      echoView.setOptions(echoOptions(display.state()));
    },
    placeProbe(seed) {
      // each window button lands off its standard view too: finding it is the exercise
      controls.setLanding(landings(seed));
      controls.setWindow('parasternal');
    },
    pose: controls.pose,
    onPose(listener) {
      posed = listener;
    },
    showPose: (pose) => scene.setPose(pose ?? controls.pose(), CASE_SECTOR),
    standardPose: (view) => presets.find((p) => p.id === view)!.pose,
    cut: (condition, pose) => caseStage.cut(condition.conditions, pose),
    compare({ condition, ...rest }) {
      display.setMain('echo');
      caseStage.compare({ conditions: condition.conditions, look: display.state().look, ...rest });
      root.toggleAttribute('data-held', rest.span !== null);
    },
    close() {
      controls.setLanding(null);
      caseStage.stop();
      delete root.dataset['case'];
      root.removeAttribute('data-held');
      display.setQuiz('off');
      echoView.setOptions(echoOptions(display.state()));
      scene.setPose(controls.pose(), sectorBefore ?? undefined);
      sectorBefore = null;
      follow(controls.pose());
    },
  });
  caseOpen.addEventListener('click', () => cases.open());
  follow(controls.pose());
  controls.onChange((pose) => {
    follow(pose);
    posed();
  });

  const footer = el('footer', { id: 'disclaimer', role: 'note' }, 'Educational aid only. Not for clinical use.');

  root.replaceChildren(toggles, viewArea, cases.element, controls.element, quiz.element, footer, notes.element);
  return {
    mainContent: () => display.state().main,
    swap,
    scene,
    echo: echoView,
    source,
    beat,
    controls,
    probeTouch,
    highlight: () => namedHighlight(display.state()),
    setHighlight,
    quiz,
    cases,
    caseStage,
  };
}
