import { viewAction, type Content, type Slot } from './gestures';
import { bindPointer } from './pointer';
import { mountScene, type SceneView } from '../scene';
import { mountEcho, type EchoView } from '../slice';
import { createProbeControls, ProbeControlModel, type ProbeControls } from '../controls';
import { viewPresets, type ViewId } from '../views';
import { buildHeartModel } from '../anatomy';
import { nextHighlight, selectedView, viewButtons, type ViewButton } from './linking';
import { quizData } from '../quiz';
import { createQuizPanel, type QuizPanel } from './quiz';
import { createNotesSheet } from './notes';

/**
 * The phone-first app shell, laid out like AngioView: toggle rows on top, a
 * main view with a small inset in its corner, and a controls panel with large
 * angle readouts, a horizontal and a vertical slider (B4, `src/controls`). The
 * echo image (B3) and 3D scene (B2) fill the views; ids below are the contract
 * with later steps.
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
  /** The probe controls (B4); their pose drives the scene. */
  readonly controls: ProbeControls;
  /** The structure highlighted in both views (M1), or `null`. */
  highlight(): string | null;
  setHighlight(partId: string | null): void;
  /** The quiz (Q1): in the controls panel's place while it runs. */
  readonly quiz: QuizPanel;
}

export function mountShell(root: HTMLElement): Shell {
  const presets = viewPresets();
  const controls = createProbeControls(new ProbeControlModel(presets, 'plax'), presets);
  const views = viewRow(viewButtons(presets), (id) => controls.setPreset(id));
  const toggles = el(
    'header',
    { id: 'toggles', 'data-region': 'toggles' },
    views.row,
    el(
      'div',
      { class: 'toggle-pair' },
      toggleRow('Labels', 'labels', ['On', 'Off'], 'On'),
      toggleRow('Color', 'color', ['On', 'Off'], 'On'),
    ),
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
  const notes = createNotesSheet();
  const notesOpen = el('button', { type: 'button', id: 'notes-open', 'aria-haspopup': 'dialog' }, "What's new");
  notesOpen.addEventListener('click', () => notes.open());
  const viewArea = el('div', { id: 'view-area' }, main, inset, caption, quizOpen, notesOpen);

  const echoView = mountEcho(controls.pose());
  const scene3d = mountScene(controls.pose());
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

  // Labels: the 3D view names what the echo image names, at the same points of the scan plane.
  let labelsOn = true;
  let highlighted: string | null = null;
  // Q1: while a quiz question is open, nothing on screen may name the answer
  let quizPhase: 'asking' | 'revealed' | 'off' = 'off';
  const syncLabels = (): void => {
    if (quizPhase === 'asking') {
      scene3d.setLabels([], null);
      return;
    }
    const points = labelsOn ? echoView.labelPoints() : echoView.labelPoints().filter((l) => l.partId === highlighted);
    const info = highlighted ? scene3d.content?.info(highlighted) : undefined;
    // a highlighted part the plane does not cut is named at its centre
    const extra =
      highlighted && info && !points.some((l) => l.partId === highlighted)
        ? [{ partId: highlighted, label: info.label, point: info.centre }]
        : [];
    scene3d.setLabels([...points, ...extra], highlighted);
  };
  echoView.onPaint(syncLabels);

  // Color: tissue tints and the highlight's part colour tell structures apart, so a quiz question is asked in grey.
  let colourOn = true;
  const syncColour = (): void => {
    const asking = quizPhase === 'asking';
    echoView.setOptions({ colour: colourOn && !asking, highlightColour: asking ? '#fff' : undefined });
  };

  const setHighlight = (partId: string | null): void => {
    const info = partId ? scene3d.content?.info(partId) : undefined;
    highlighted = partId && (info || !scene3d.content) ? partId : null;
    echoView.setOptions({ highlight: highlighted, highlightLabel: true });
    scene3d.setHighlight(highlighted);
    caption.hidden = highlighted === null;
    captionName.textContent = info?.label ?? highlighted ?? '';
    swatch.style.background = info?.colour ?? 'transparent';
    syncLabels();
  };

  toggles.addEventListener('change', (e) => {
    const { name, value } = (e as CustomEvent<{ name: string; value: string }>).detail;
    if (name === 'labels') {
      labelsOn = value === 'On';
      if (quizPhase !== 'asking') echoView.setOptions({ labels: labelsOn });
      syncLabels();
    }
    if (name === 'color') {
      colourOn = value === 'On';
      syncColour();
      scene3d.setColour(colourOn);
    }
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

  // x, y: element-local CSS px (bindPointer)
  const pickAt = (kind: Content, x: number, y: number): string | undefined =>
    kind === 'echo' ? echoView.pick(x, y)?.partId : scene3d.pick(x, y);

  const wire = (node: HTMLElement, kind: Content): void => {
    bindPointer(node, {
      onTap(x, y) {
        if (quizPhase !== 'off') {
          // in a quiz, a tap on the echo image only answers a tap question, on the image of that question
          const hit = kind === 'echo' && quiz.wantsTap() ? echoView.planeAt(x, y) : undefined;
          if (hit && hit.pose === quizPose) quiz.tap(hit);
          return;
        }
        const a = viewAction(slotOf(node), kind, 'tap');
        if (a === 'swap') swap();
        if (a === 'highlight') setHighlight(nextHighlight(highlighted, pickAt(kind, x, y)));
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

  const follow = (pose: ReturnType<ProbeControls['pose']>): void => {
    scene.setPose(pose);
    views.select(selectedView(pose, presets));
  };
  follow(controls.pose());
  controls.onChange(follow);

  // Q1 quiz: the deck comes from the presets and part labels only (src/quiz)
  let quizPose: ReturnType<ProbeControls['pose']> | null = null;
  const quiz = createQuizPanel(quizData(buildHeartModel(), presets), {
    async showView(id) {
      if (content !== 'echo') swap();
      quizPose = null;
      controls.setPreset(id);
      await echoView.settled();
      const shown = echoView.state();
      quizPose = shown.pose;
      return !shown.failed;
    },
    highlight(partId, named) {
      if (named) {
        setHighlight(partId);
        return;
      }
      setHighlight(null);
      echoView.setOptions({ highlight: partId, highlightLabel: false });
    },
    setPhase(phase) {
      quizPhase = phase;
      if (phase === 'off') delete root.dataset['quiz'];
      else root.dataset['quiz'] = phase;
      echoView.setOptions({ labels: phase === 'asking' ? false : labelsOn });
      syncColour();
      if (phase === 'off') setHighlight(null);
      syncLabels();
    },
  });
  quizOpen.addEventListener('click', () => {
    const seed = Number(new URLSearchParams(location.search).get('seed'));
    void quiz.start(Number.isInteger(seed) && seed > 0 ? seed : undefined);
  });

  const footer = el('footer', { id: 'disclaimer', role: 'note' }, 'Educational aid only. Not for clinical use.');

  root.replaceChildren(toggles, viewArea, controls.element, quiz.element, footer, notes.element);
  return {
    mainContent: () => content,
    swap,
    scene,
    echo: echoView,
    controls,
    highlight: () => highlighted,
    setHighlight,
    quiz,
  };
}
