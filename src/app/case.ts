import type { ProbePose } from '../core';
import { FINDINGS, namedCondition, type Finding, type NamedCondition, type Span } from '../pathology';
import type { Slice } from '../slice/geometry';
import {
  ANSWERS,
  CASE_VIEWS,
  FINDING_INFO,
  adviseCaseView,
  drawCase,
  markCase,
  type CaseAnswer,
  type CaseResult,
  type CaseViewId,
  type FindingResult,
} from '../quiz';
import type { QuizPhase } from './display';

/**
 * The case quiz (plan step P4): a hidden heart, its views to be found with
 * the probe, the seven questions of the report form, and the explanation
 * beside a normal heart. The rules are `src/quiz`'s; this is the panel and
 * the order of things. Nothing here writes the condition anywhere in the page
 * before the answers are in.
 */

export interface CaseHost {
  setPhase(phase: QuizPhase): void;
  /** Play the hidden heart on the echo image. */
  show(condition: NamedCondition): void;
  /** Put the probe at the first window, off every view, as each window button does while a case runs. */
  placeProbe(seed: number): void;
  pose(): ProbePose;
  /** Called with every new pose while the probe is hers to move. */
  onPose(listener: () => void): void;
  /** Show the image at a saved pose, or at the probe's own with `null`. */
  showPose(pose: ProbePose | null): void;
  /** A standard view's pose, for a view she did not find. */
  standardPose(view: CaseViewId): ProbePose;
  cut(condition: NamedCondition, pose: ProbePose): Promise<Slice | null>;
  compare(o: { condition: NamedCondition; pose: ProbePose; outline: string | null; span: Span | null }): void;
  close(): void;
}

export type CaseStep = 'intro' | 'find' | 'answer' | 'result';

export interface CasePanel {
  readonly element: HTMLElement;
  /** Show what a case is; `begin` starts one. */
  open(): void;
  /** Start a case (tests: with a named condition or a seed; else a random one). */
  begin(o?: { seed?: number; condition?: string }): void;
  stop(): void;
  running(): boolean;
  /** Plain-data snapshot for tests. */
  state(): { step: CaseStep | null; target: CaseViewId; found: CaseViewId[]; missing: readonly string[]; checked: boolean; question: number; result: CaseResult | null };
}

const NORMAL = namedCondition('normal');

const SHORT: Readonly<Record<CaseViewId, string>> = { plax: 'PLAX', 'psax-pm': 'PSAX', a4c: 'A4C', 'subcostal-4c': 'SC 4C', 'subcostal-ivc': 'IVC' };
const FULL: Readonly<Record<CaseViewId, string>> = {
  plax: 'parasternal long axis',
  'psax-pm': 'parasternal short axis at the papillary muscles',
  a4c: 'apical four-chamber view',
  'subcostal-4c': 'subcostal four-chamber view',
  'subcostal-ivc': 'inferior vena cava, along its length',
};
const FINDING_SHORT: Readonly<Record<Finding, string>> = {
  'lv-dilated': 'LV size',
  'lv-impaired': 'LV pump',
  'rv-dilated': 'RV size',
  'rv-impaired': 'RV pump',
  'low-preload': 'Preload',
  'pericardial-fluid': 'Heart fluid',
  'pleural-fluid': 'Chest fluid',
};
const ANSWER_TEXT: Readonly<Record<CaseAnswer, string>> = { yes: 'Yes', no: 'No', unable: 'Unable to assess' };
/** The probe must rest this long before its image is checked, ms. */
const REST_MS = 180;
/** Missing structures named at once. */
const NAMED = 3;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}
/** Swap in new children, unless they read the same as the ones there: a finger or the focus may be on one of them. */
function redraw(parent: HTMLElement, ...children: HTMLElement[]): void {
  const html = children.map((c) => c.outerHTML).join('');
  if (parent.innerHTML !== html) parent.replaceChildren(...children);
}
function button(text: string, onClick: () => void, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el('button', { type: 'button', ...attrs }, text);
  b.addEventListener('click', onClick);
  return b;
}

/** "a, b, c and 2 more". */
function listed(items: readonly string[]): string {
  if (items.length <= NAMED + 1) return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  return `${items.slice(0, NAMED).join(', ')} and ${items.length - NAMED} more`;
}

/** What the mark says about her answer. */
export function markText(r: FindingResult): string {
  const said = r.given === 'unable' ? 'unable to assess' : r.given;
  switch (r.mark) {
    case 'right':
      return 'Right.';
    case 'wrong':
      return r.given === 'unable' ? 'Your views could answer this one.' : `Not quite: you said ${said}.`;
    case 'fair':
      return 'Unable to assess was fair: the views you found do not answer it.';
    case 'unsupported':
      return `You said ${said}, but the views you found ${r.given === 'yes' ? 'do not show it' : 'cannot rule it out'}, so it does not count.`;
  }
}

export function createCasePanel(host: CaseHost): CasePanel {
  const title = el('h2', { id: 'case-title' });
  const exit = button('Exit', () => panel.stop(), { id: 'case-exit', class: 'case-small', 'aria-label': 'Exit the case' });
  const chips = el('div', { id: 'case-chips', role: 'group' });
  const text = el('div', { id: 'case-text', role: 'status', 'aria-live': 'polite' });
  const choices = el('div', { id: 'case-choices', role: 'group', 'aria-label': 'Answers' });
  const actions = el('div', { id: 'case-actions' });
  const note = el('p', { id: 'case-note' }, 'The patient breathes spontaneously. An accredited trainer has not checked these cases yet.');
  const element = el('section', { id: 'case', 'data-region': 'case', 'aria-label': 'Case', hidden: '' }, el('div', { class: 'case-top' }, title, exit), chips, text, choices, actions, note);

  let step: CaseStep | null = null;
  let condition: NamedCondition = namedCondition('normal');
  let target: CaseViewId = CASE_VIEWS[0];
  let found = new Map<CaseViewId, { pose: ProbePose; slice: Slice }>();
  let missing: readonly string[] = [];
  let checked = false; // the image at the probe has been checked for the target
  let question = 0;
  let loop: CaseViewId | null = null; // the saved loop on show while answering
  let answers: Partial<Record<Finding, CaseAnswer>> = {};
  let result: CaseResult | null = null;
  let shown: Finding = FINDINGS[0];
  let run = 0; // drops the check of an older pose, target or case
  let timer = 0;

  const chip = (label: string, name: string, o: { pressed: boolean; mark?: string; off?: boolean }, onClick: () => void): HTMLButtonElement =>
    button(label, onClick, { 'aria-label': name, 'aria-pressed': String(o.pressed), ...(o.mark ? { 'data-mark': o.mark } : {}), ...(o.off ? { disabled: '' } : {}) });
  const slices = (): Map<CaseViewId, Slice> => new Map([...found].map(([v, f]) => [v, f.slice]));

  const drawFind = (): void => {
    const left = CASE_VIEWS.filter((v) => !found.has(v));
    title.textContent = left.length === 0 ? 'All five views found' : `Find the views: ${found.size} of ${CASE_VIEWS.length}`;
    chips.setAttribute('aria-label', 'Views to find');
    redraw(chips,
      ...CASE_VIEWS.map((v) => chip(SHORT[v], `${FULL[v]}${found.has(v) ? ', found' : ''}`, { pressed: v === target, ...(found.has(v) ? { mark: 'found' } : {}) }, () => aim(v))),
    );
    const here = checked && missing.length === 0;
    const lines = [el('p', {}, found.has(target) ? `Saved: ${FULL[target]}.` : `Look for the ${FULL[target]}.`)];
    if (!checked) lines.push(el('p', { class: 'case-quiet' }, 'Checking the image…'));
    else if (here) lines.push(el('p', { class: 'case-good' }, 'It shows everything it should. You can still improve it.'));
    else lines.push(el('p', { class: 'case-quiet' }, `${found.has(target) ? 'This image is not saved. ' : ''}Still needed: ${listed(missing)}.`));
    text.replaceChildren(...lines);
    choices.replaceChildren();
    const next = left.find((v) => CASE_VIEWS.indexOf(v) > CASE_VIEWS.indexOf(target)) ?? left[0];
    const go = button(left.length === 0 ? 'Answer the questions' : 'Go to the questions', toAnswers, { id: 'case-answer', ...(left.length === 0 ? { class: 'case-primary' } : {}) });
    redraw(actions, go, ...(found.has(target) && next ? [button(`Next: ${SHORT[next]}`, () => aim(next), { id: 'case-next', class: 'case-primary' })] : []));
  };

  /** Judge the image at the probe once it rests: on the slice of this very heart, in words that hold for any. */
  const check = (delay = REST_MS): void => {
    if (step !== 'find') return;
    const mine = ++run;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const pose = host.pose();
      const view = target;
      void Promise.all([host.cut(condition, pose), host.cut(NORMAL, pose)]).then(([slice, normal]) => {
        if (mine !== run || step !== 'find') return;
        const r = slice && normal ? adviseCaseView(view, slice, normal) : { found: false, missing: ['an image: move the probe a little'] };
        checked = true;
        missing = r.missing;
        if (slice && r.found) found.set(view, { pose, slice });
        drawFind();
      });
    }, delay);
  };
  host.onPose(() => check());

  function aim(v: CaseViewId): void {
    target = v;
    checked = false;
    drawFind();
    check(0);
  }

  function toFind(): void {
    step = 'find';
    element.dataset['step'] = step;
    host.setPhase('finding');
    host.showPose(null);
    aim(CASE_VIEWS.find((v) => !found.has(v)) ?? target);
  }

  const showLoop = (v: CaseViewId | null): void => {
    loop = v;
    host.showPose(v ? found.get(v)!.pose : null);
  };
  /** The saved loop to look at first for a question: one of the views it takes. */
  const loopFor = (f: Finding): CaseViewId | null => FINDING_INFO[f].needs.flat().find((v) => found.has(v)) ?? loop ?? CASE_VIEWS.find((v) => found.has(v)) ?? null;

  function toAnswers(): void {
    run++;
    step = 'answer';
    element.dataset['step'] = step;
    host.setPhase('asking');
    question = Math.max(0, FINDINGS.findIndex((f) => !answers[f]));
    ask();
  }

  function ask(): void {
    showLoop(loopFor(FINDINGS[question]!));
    drawAnswer();
  }

  function drawAnswer(): void {
    const f = FINDINGS[question]!;
    const complete = FINDINGS.every((x) => answers[x]);
    title.textContent = `${question + 1} of ${FINDINGS.length}`;
    chips.setAttribute('aria-label', 'Your loops');
    chips.replaceChildren(
      ...CASE_VIEWS.map((v) =>
        chip(SHORT[v], found.has(v) ? `Show your loop: ${FULL[v]}` : `${FULL[v]}, not found`, { pressed: v === loop, off: !found.has(v) }, () => {
          showLoop(v);
          drawAnswer();
        }),
      ),
    );
    text.replaceChildren(el('p', { id: 'case-question' }, FINDING_INFO[f].question));
    if (found.size === 0) text.append(el('p', { class: 'case-quiet' }, 'You have not found a view yet.'));
    choices.replaceChildren(
      ...ANSWERS.map((a) =>
        button(ANSWER_TEXT[a], () => {
          answers = { ...answers, [f]: a };
          if (question + 1 < FINDINGS.length) {
            question++;
            ask();
          } else drawAnswer();
        }, { 'data-value': a, 'aria-pressed': String(answers[f] === a) }),
      ),
    );
    actions.replaceChildren(button('Find views', toFind, { id: 'case-probe' }));
    if (question > 0) {
      actions.prepend(
        button('Back', () => {
          question--;
          ask();
        }, { id: 'case-back' }),
      );
    }
    if (complete) actions.append(button('Check answers', finish, { id: 'case-check', class: 'case-primary' }));
  }

  function finish(): void {
    result = markCase(condition, slices(), answers as Record<Finding, CaseAnswer>);
    step = 'result';
    element.dataset['step'] = step;
    host.setPhase('revealed');
    const first = result.findings.find((r) => r.truth === 'yes') ?? result.findings.find((r) => r.mark !== 'right') ?? result.findings[0]!;
    void explain(first.finding);
  }

  async function explain(f: Finding): Promise<void> {
    shown = f;
    drawResult();
    const mine = ++run;
    const r = result!.findings.find((x) => x.finding === f)!;
    const info = FINDING_INFO[f];
    const own = r.own ? found.get(r.view) : undefined;
    const pose = own?.pose ?? host.standardPose(r.view);
    const slice = own?.slice ?? (await host.cut(condition, pose));
    if (mine !== run || step !== 'result') return;
    const yes = r.truth === 'yes';
    const span = yes && slice ? (info.locate?.(slice, r.view) ?? null) : null;
    if (span && slice && info.where) text.querySelector('#case-where')!.textContent = info.where(slice, r.view);
    const cut = new Set(slice?.regions.map((x) => x.partId));
    host.compare({ condition, pose, outline: info.parts.find((p) => cut.has(p)) ?? null, span });
  }

  function drawResult(): void {
    const { findings, right, answerable } = result!;
    const r = findings.find((x) => x.finding === shown)!;
    const info = FINDING_INFO[shown];
    title.textContent = `${condition.name}: ${right} of ${FINDINGS.length} right`;
    chips.setAttribute('aria-label', 'Findings');
    chips.replaceChildren(
      ...findings.map((x) => chip(FINDING_SHORT[x.finding], `${FINDING_INFO[x.finding].question} ${markText(x)}`, { pressed: x.finding === shown, mark: x.mark }, () => void explain(x.finding))),
    );
    text.replaceChildren(
      el('p', { id: 'case-verdict', 'data-mark': r.mark }, el('strong', {}, `${info.question} ${ANSWER_TEXT[r.truth]}. `), markText(r)),
      el('p', {}, r.truth === 'yes' ? info.yes : info.no, ' ', el('span', { id: 'case-where' })),
      el('p', { class: 'case-quiet' }, `${info.criterion} Shown: ${r.own ? 'your' : 'the standard'} ${SHORT[r.view]}.`),
    );
    if (answerable < FINDINGS.length) text.append(el('p', { class: 'case-quiet' }, `The views you found could answer ${answerable} of ${FINDINGS.length}.`));
    choices.replaceChildren();
    actions.replaceChildren(button('New case', () => panel.begin(), { id: 'case-new', class: 'case-primary' }));
  }

  function drawIntro(): void {
    title.textContent = 'Scan a patient';
    chips.replaceChildren();
    text.replaceChildren(
      el('p', {}, 'The heart may be normal or not. Find five views with the probe: tap the small 3D picture to move it by touch, or use the sliders.'),
      el('p', {}, 'Then answer the seven FUSIC Heart questions from your loops, and see each one explained beside a normal heart.'),
      el('p', { class: 'case-quiet' }, 'The 3D picture always shows a normal heart. “Unable to assess” is fair only when you did not find the view for it.'),
    );
    choices.replaceChildren();
    actions.replaceChildren(button('Start', () => panel.begin(), { id: 'case-start', class: 'case-primary' }));
  }

  const panel: CasePanel = {
    element,
    open() {
      step = 'intro';
      element.dataset['step'] = step;
      element.hidden = false;
      host.setPhase('asking');
      drawIntro();
    },
    begin({ seed = Math.floor(Math.random() * 2 ** 31), condition: id } = {}) {
      run++;
      condition = id === undefined ? drawCase(seed) : namedCondition(id);
      found = new Map();
      answers = {};
      result = null;
      question = 0;
      loop = null;
      target = CASE_VIEWS[0];
      element.hidden = false;
      host.setPhase('finding');
      host.show(condition);
      host.placeProbe(seed);
      toFind();
    },
    stop() {
      run++;
      clearTimeout(timer);
      step = null;
      element.hidden = true;
      host.close();
    },
    running: () => step !== null,
    state: () => ({ step, target, found: [...found.keys()], missing, checked, question, result }),
  };
  return panel;
}
