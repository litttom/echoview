import type { PlanePoint, SectorSettings } from '../core';
import type { Slice } from '../slice/geometry';
import type { ViewId } from '../views';
import {
  addAnswer,
  buildDeck,
  checkAnswer,
  emptyScore,
  lowerFirst,
  weakest,
  type AnswerResult,
  type Question,
  type QuizData,
  type Score,
} from '../quiz';

/**
 * The quiz panel (plan step Q1): takes the controls panel's place while a
 * quiz runs. It asks the `src/quiz` deck's questions on the shell's echo
 * image and reports through `QuizHost`, so it knows nothing of the DOM
 * outside its own panel.
 */

/** What the panel needs from the shell. */
export interface QuizHost {
  /** Put the view's preset on the echo image; resolves once the image shows it (`true`) or could not be drawn (`false`). */
  showView(id: ViewId): Promise<boolean>;
  /** Highlight a structure on the echo image; `named`: with its label (after answering) or without (while asking). */
  highlight(partId: string | null, named: boolean): void;
  /** `asking`: hide what would give the answer away; `revealed`: show labels and the 3D view again; `off`: quiz closed. */
  setPhase(phase: 'asking' | 'revealed' | 'off'): void;
}

/** A tap on the echo image, in image-plane mm, with the slice it was made on. */
export interface QuizTap {
  readonly point: PlanePoint;
  readonly slice: Slice;
  readonly sector: SectorSettings;
}

export interface QuizPanel {
  readonly element: HTMLElement;
  /** Start a new deck (seed: the URL's `?seed=` in tests, else random). */
  start(seed?: number): Promise<void>;
  stop(): void;
  /** Whether a tap on the echo image now answers a question. */
  wantsTap(): boolean;
  tap(t: QuizTap): void;
  /** Plain-data snapshot for tests. */
  state(): QuizPanelState;
}

export interface QuizPanelState {
  readonly running: boolean;
  readonly index: number;
  readonly length: number;
  readonly question: Question | null;
  readonly answered: AnswerResult | null;
  readonly score: Score;
}

/** Questions per quiz: one round, every preset once. */
export const quizLength = (data: QuizData): number => data.views.length;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

export function createQuizPanel(data: QuizData, host: QuizHost, length = quizLength(data)): QuizPanel {
  const progress = el('span', { id: 'quiz-progress' });
  const scoreLine = el('span', { id: 'quiz-score' });
  const exit = el('button', { type: 'button', id: 'quiz-exit', class: 'quiz-small' }, 'Exit quiz');
  const prompt = el('h2', { id: 'quiz-prompt' });
  const choices = el('div', { id: 'quiz-choices', role: 'group', 'aria-label': 'Answers' });
  const feedback = el('p', { id: 'quiz-feedback', role: 'status', 'aria-live': 'polite' });
  const next = el('button', { type: 'button', id: 'quiz-next', class: 'quiz-primary', hidden: '' }, 'Next');
  const element = el(
    'section',
    { id: 'quiz', 'data-region': 'quiz', 'aria-label': 'Quiz', hidden: '' },
    el('div', { class: 'quiz-top' }, progress, scoreLine, exit),
    prompt,
    choices,
    el('div', { class: 'quiz-bottom' }, feedback, next),
  );

  let deck: Question[] = [];
  let index = 0;
  let score = emptyScore();
  let answered: AnswerResult | null = null;
  let ready = false; // the echo image shows the question's view
  let skipped = false; // the question's image could not be drawn: it is not scored
  let running = false;
  let token = 0; // drops a showView that resolves after the quiz moved on

  const renderScore = (): void => {
    progress.textContent = `Question ${Math.min(index + 1, deck.length)} of ${deck.length}`;
    scoreLine.textContent = `Score ${score.correct}/${score.asked}${score.streak > 1 ? ` · streak ${score.streak}` : ''}`;
  };

  const showNext = (): void => {
    next.textContent = index + 1 < deck.length ? 'Next' : 'See score';
    next.hidden = false;
  };

  const answer = (r: AnswerResult): void => {
    const q = deck[index]!;
    answered = r;
    score = addAnswer(score, q, r);
    element.dataset['result'] = r.correct ? 'correct' : 'wrong';
    if (q.kind === 'view') {
      feedback.textContent = r.correct ? `Correct: ${r.expectedLabel}.` : `Not quite: this is the ${r.expectedLabel}.`;
    } else {
      const given = r.givenLabel ? `that is the ${lowerFirst(r.givenLabel)}` : 'that missed every structure';
      feedback.textContent = r.correct
        ? `Correct: the ${lowerFirst(r.expectedLabel)}.`
        : `Not quite: ${given}. The ${lowerFirst(r.expectedLabel)} is highlighted.`;
      host.highlight(r.expectedId, true);
    }
    for (const b of choices.querySelectorAll<HTMLButtonElement>('button')) {
      b.disabled = true;
      const v = b.dataset['value'];
      if (v === r.expectedId) b.dataset['mark'] = 'right';
      else if (v === r.givenId) b.dataset['mark'] = 'wrong';
    }
    host.setPhase('revealed');
    showNext();
    renderScore();
  };

  const ask = async (): Promise<void> => {
    const q = deck[index]!;
    const my = ++token;
    answered = null;
    ready = false;
    skipped = false;
    delete element.dataset['result'];
    element.dataset['kind'] = q.kind;
    next.hidden = true;
    feedback.textContent = '';
    prompt.textContent = q.prompt;
    choices.replaceChildren();
    host.setPhase('asking');
    host.highlight(q.kind === 'name' ? q.target.id : null, false);
    if (q.kind !== 'tap') {
      const options = q.kind === 'name' ? q.choices.map((c) => ({ id: c.id, text: c.label, name: c.label })) : q.choices.map((c) => ({ id: c.id, text: c.short, name: c.name }));
      for (const o of options) {
        const b = el('button', { type: 'button', 'data-value': o.id, 'aria-label': o.name, disabled: '' }, o.text);
        b.addEventListener('click', () => {
          if (ready && !answered) answer(checkAnswer(data, q, { choice: o.id }));
        });
        choices.append(b);
      }
    }
    renderScore();
    const drawn = await host.showView(q.viewId);
    if (my !== token || !running) return;
    if (!drawn) {
      skipped = true;
      feedback.textContent = 'This image could not be drawn, so the question does not count.';
      showNext();
      return;
    }
    ready = true;
    for (const b of choices.querySelectorAll<HTMLButtonElement>('button')) b.disabled = false;
    element.dataset['ready'] = 'true';
  };

  const finish = (): void => {
    token++;
    ready = false;
    element.dataset['kind'] = 'done';
    delete element.dataset['result'];
    host.highlight(null, true);
    host.setPhase('revealed');
    const weak = weakest(score.byView).map((id) => data.views.find((v) => v.id === id)?.short ?? id);
    prompt.textContent = `Quiz done: ${score.correct} of ${score.asked}`;
    feedback.textContent = weak.length
      ? `Practise: ${weak.slice(0, 4).join(', ')}.`
      : score.asked > 0
        ? 'Every answer right.'
        : 'No image could be drawn, so nothing was scored.';
    choices.replaceChildren();
    next.textContent = 'New quiz';
    next.hidden = false;
    index = deck.length;
    renderScore();
    progress.textContent = 'Done';
  };

  next.addEventListener('click', () => {
    if (index >= deck.length) {
      void panel.start();
      return;
    }
    if (!answered && !skipped) return;
    index++;
    delete element.dataset['ready'];
    if (index < deck.length) void ask();
    else finish();
  });

  const panel: QuizPanel = {
    element,
    async start(seed = Math.floor(Math.random() * 2 ** 31)) {
      deck = buildDeck(data, { seed, length });
      index = 0;
      score = emptyScore();
      running = true;
      element.hidden = false;
      element.dataset['seed'] = String(seed);
      await ask();
    },
    stop() {
      running = false;
      token++;
      element.hidden = true;
      host.highlight(null, true);
      host.setPhase('off');
    },
    wantsTap: () => running && ready && !answered && deck[index]?.kind === 'tap',
    tap(t) {
      const q = deck[index];
      if (!panel.wantsTap() || !q) return;
      answer(checkAnswer(data, q, { tap: t.point, slice: t.slice, options: { sector: t.sector } }));
    },
    state: () => ({ running, index, length: deck.length, question: deck[index] ?? null, answered, score }),
  };
  exit.addEventListener('click', () => panel.stop());
  return panel;
}
