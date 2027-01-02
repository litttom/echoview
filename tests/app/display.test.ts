import { describe, expect, it } from 'vitest';
import {
  answerOpen,
  createDisplay,
  echoOptions,
  heartbeat,
  INITIAL_DISPLAY,
  namedHighlight,
  probeInReach,
  type Display,
  type DisplayState,
} from '../../src/app/display';

/** A display with every change it reports. */
function watched(): { display: Display; changes: [DisplayState, DisplayState][] } {
  const display = createDisplay();
  const changes: [DisplayState, DisplayState][] = [];
  display.onChange((state, before) => changes.push([state, before]));
  return { display, changes };
}

describe('display state (K2)', () => {
  it('starts with labels, colour and the scan look on, the echo image in the main view, nothing highlighted and no quiz', () => {
    expect(createDisplay().state()).toEqual({
      labels: true,
      colour: true,
      look: true,
      highlight: null,
      view: null,
      main: 'echo',
      quiz: 'off',
      probeTouched: false,
      playing: true,
    });
  });

  it('the heart beats while playing, is held in its phase when paused, and lies still through any quiz', () => {
    const at = (quiz: DisplayState['quiz'], playing: boolean) => heartbeat({ ...INITIAL_DISPLAY, quiz, playing });
    expect(at('off', true)).toBe('beats');
    expect(at('off', false)).toBe('held');
    for (const playing of [true, false]) for (const quiz of ['asking', 'revealed'] as const) expect(at(quiz, playing)).toBe('still');
  });

  const setters: [string, (d: Display) => void, Partial<DisplayState>][] = [
    ['setLabels', (d) => d.setLabels(false), { labels: false }],
    ['setColour', (d) => d.setColour(false), { colour: false }],
    ['setLook', (d) => d.setLook(false), { look: false }],
    ['setHighlight', (d) => d.setHighlight('lv-cavity'), { highlight: { partId: 'lv-cavity', named: true } }],
    ['setHighlight unnamed', (d) => d.setHighlight('lv-cavity', false), { highlight: { partId: 'lv-cavity', named: false } }],
    ['setView', (d) => d.setView('a4c'), { view: 'a4c' }],
    ['setMain', (d) => d.setMain('scene'), { main: 'scene' }],
    ['setQuiz', (d) => d.setQuiz('asking'), { quiz: 'asking' }],
    ['setPlaying', (d) => d.setPlaying(false), { playing: false }],
    ['setProbeTouched', (d) => d.setProbeTouched(), { probeTouched: true }],
  ];
  for (const [name, run, patch] of setters) {
    it(`${name} changes only its own field, tells listeners once with both states, and is silent when repeated`, () => {
      const { display, changes } = watched();
      run(display);
      expect(display.state()).toEqual({ ...INITIAL_DISPLAY, ...patch });
      expect(changes).toEqual([[{ ...INITIAL_DISPLAY, ...patch }, INITIAL_DISPLAY]]);
      run(display);
      expect(changes).toHaveLength(1);
    });
  }

  it('naming the outlined structure is a change', () => {
    const { display, changes } = watched();
    display.setHighlight('lv-cavity', false);
    display.setHighlight('lv-cavity');
    expect(changes).toHaveLength(2);
  });

  it('closing the quiz clears the highlight in the same change and keeps the toggles', () => {
    const { display, changes } = watched();
    display.setLabels(false);
    display.setQuiz('asking');
    display.setHighlight('lv-cavity');
    display.setQuiz('revealed');
    expect(display.state().highlight).not.toBeNull();
    changes.length = 0;
    display.setQuiz('off');
    expect(changes).toHaveLength(1);
    expect(display.state()).toEqual({ ...INITIAL_DISPLAY, labels: false });
  });

  it('a state read earlier does not change later', () => {
    const { display } = watched();
    const before = display.state();
    display.setLabels(false);
    expect(before.labels).toBe(true);
    expect(Object.isFrozen(display.state())).toBe(true);
  });

  it('an unsubscribed listener is not called, also when it unsubscribes during a change', () => {
    const display = createDisplay();
    const calls: string[] = [];
    const off = display.onChange(() => {
      calls.push('a');
      off();
    });
    display.onChange(() => calls.push('b'));
    display.setLabels(false);
    display.setLabels(true);
    expect(calls).toEqual(['a', 'b', 'b']);
  });
});

describe('what the state means on screen (K2)', () => {
  const state = (patch: Partial<DisplayState>): DisplayState => ({ ...INITIAL_DISPLAY, ...patch });

  it('the echo image follows the toggles and the highlight', () => {
    expect(echoOptions(state({}))).toEqual({
      labels: true,
      colour: true,
      look: true,
      highlight: null,
      highlightLabel: true,
      highlightColour: undefined,
    });
    expect(echoOptions(state({ labels: false, colour: false, look: false, highlight: { partId: 'aorta', named: true } }))).toEqual({
      labels: false,
      colour: false,
      look: false,
      highlight: 'aorta',
      highlightLabel: true,
      highlightColour: undefined,
    });
  });

  it('an open question is asked without labels, in grey, with an unnamed white outline, whatever the toggles say', () => {
    expect(echoOptions(state({ quiz: 'asking', highlight: { partId: 'aorta', named: false } }))).toEqual({
      labels: false,
      colour: false,
      look: true,
      highlight: 'aorta',
      highlightLabel: false,
      highlightColour: '#fff',
    });
    expect(echoOptions(state({ quiz: 'revealed' }))).toEqual(echoOptions(state({})));
  });

  it('while a view is to be found, the image is as bare as for a question, but the probe is in reach (P4)', () => {
    const finding = state({ quiz: 'finding', main: 'scene' });
    expect(answerOpen(finding)).toBe(true);
    expect(echoOptions(finding)).toEqual(echoOptions(state({ quiz: 'asking' })));
    expect(probeInReach(finding)).toBe(true);
    expect(probeInReach(state({ quiz: 'finding' }))).toBe(false);
    for (const quiz of ['asking', 'revealed'] as const) expect(probeInReach(state({ quiz, main: 'scene' })), quiz).toBe(false);
  });

  it("a question's outline is not a named highlight", () => {
    expect(namedHighlight(state({}))).toBeNull();
    expect(namedHighlight(state({ highlight: { partId: 'aorta', named: true } }))).toBe('aorta');
    expect(namedHighlight(state({ highlight: { partId: 'aorta', named: false } }))).toBeNull();
  });
});
