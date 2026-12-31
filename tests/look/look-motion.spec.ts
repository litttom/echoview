import { expect, test, type Page } from '@playwright/test';
import { tissueMotion } from '../../src/anatomy';
import { NORMAL_CONDITIONS, dot, loopStates, planeFromPose, planeToScreen, screenToPlane, sub, tiltPose, type HeartState, type ProbePose, type Vec3 } from '../../src/core';
import { MOTION_BUDGET as BUDGET } from '../../src/slice/budget';
import { echoLayout } from '../../src/slice/image';
import { viewPreset } from '../../src/views';
import { timeLook } from './page-work';

/**
 * The ultrasound look on the beating heart (plan v2, step R4), at 390x844:
 * the grain travels with the muscle, and the labels and highlight change in
 * the same frame as the picture under them. What a frame costs the page is
 * part of the playback benchmark (tests/scene/motion.spec.ts).
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

interface Hook {
  beat: { start(): void; ready(): Promise<void> };
  echo: {
    element: HTMLCanvasElement;
    under: HTMLCanvasElement;
    renderNow(): void;
    settled(): Promise<void>;
    looped(): Promise<void>;
    setPose(p: ProbePose): void;
    setLoop(states: readonly HeartState[] | null): void;
    showFrame(i: number): void;
    state(): { look: boolean; frame: number | null; frames: number };
    pick(x: number, y: number): { partId: string } | undefined;
    setOptions(o: { labels?: boolean; colour?: boolean; highlight?: string }): void;
  };
}
type W = Window & { __echoview: Hook };

const states = loopStates(NORMAL_CONDITIONS, { phases: BUDGET.phases, beatsPerBreath: 1 });

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('./?debug');
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__echoview.echo.state().look)).toBe(true);
  return errors;
}

/** The still picture and those of some phases: the greys at device resolution, and which CSS pixels (every 2nd) are LV muscle. */
async function pictures(page: Page, pose: ProbePose, phases: readonly number[]) {
  const r = await page.evaluate(async ({ states, pose, phases }) => {
    const { echo } = (window as unknown as W).__echoview;
    const w = echo.element.clientWidth;
    const h = echo.element.clientHeight;
    const grab = async (): Promise<{ grey: string; muscle: number[] }> => {
      echo.renderNow();
      while (!echo.state().look) await new Promise((f) => setTimeout(f, 2));
      const c = document.createElement('canvas');
      c.width = 2 * w;
      c.height = 2 * h;
      const g = c.getContext('2d')!;
      g.drawImage(echo.under, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let grey = '';
      for (let i = 0; i < d.length; i += 4) grey += String.fromCharCode(d[i]!);
      const muscle: number[] = [];
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (/^(lv-wall|iv-septum)$/.test(echo.pick(x, y)?.partId ?? '')) muscle.push(y * w + x);
      return { grey, muscle };
    };
    echo.setOptions({ labels: false, colour: false });
    echo.setPose(pose);
    await echo.settled();
    const still = await grab();
    echo.setLoop(states);
    await echo.looped();
    const beating = [];
    for (const i of phases) {
      echo.showFrame(i);
      beating.push(await grab());
    }
    return { w, h, still, beating };
  }, { states, pose, phases });
  return r;
}

const correlation = (p: readonly (readonly [number, number])[]): number => {
  let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
  for (const [x, y] of p) {
    a += x; b += y; aa += x * x; bb += y * y; ab += x * y;
  }
  const n = p.length;
  return (n * ab - a * b) / Math.sqrt((n * aa - a * a) * (n * bb - b * b));
};

/** The grain alone: each device pixel against the mean of the 19x19 round it. */
function grainOf(grey: string, W: number, H: number): (x: number, y: number) => number {
  const sum = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1]! + (row += grey.charCodeAt(y * W + x));
  }
  const R = 9;
  return (cx, cy) => {
    const x = Math.round(2 * cx);
    const y = Math.round(2 * cy);
    if (x < R || y < R || x >= W - R || y >= H - R) return NaN;
    const s = (u: number, v: number): number => sum[v * (W + 1) + u]!;
    return grey.charCodeAt(y * W + x) - (s(x + R + 1, y + R + 1) - s(x + R + 1, y - R) - s(x - R, y + R + 1) + s(x - R, y - R)) / (2 * R + 1) ** 2;
  };
}

/** Which pictures are compared: phases 2 and 3, 3 and 4, and where the muscle stays in the image also 2 and 6. */
const NEXT = [[1, 2], [2, 3]] as const;
for (const { id, pairs } of [
  { id: 'a4c', pairs: [...NEXT, [1, 4]] },
  { id: 'plax', pairs: [...NEXT, [1, 4]] },
  // a short axis: other muscle slides into the image, so after four phases much of the grain is rightly new
  { id: 'psax-pm', pairs: NEXT },
] as const) {
  test(`${id}: the grain travels with the muscle from phase to phase, and starts from the still picture`, async ({ page }) => {
    const errors = await open(page);
    const pose = viewPreset(id).pose;
    const phases = [0, 2, 3, 4, 6];
    const r = await pictures(page, pose, phases);
    expect(r.beating[0]!.grey === r.still.grey, 'end-diastole is the still picture').toBe(true);

    const plane = planeFromPose(pose);
    const layout = echoLayout({ width: r.w, height: r.h });
    const grain = r.beating.map((b) => grainOf(b.grey, 2 * r.w, 2 * r.h));
    const muscle = r.beating.map((b) => new Set(b.muscle));
    for (const [a, b] of pairs) {
      const from = tissueMotion(states[phases[a]!]!);
      const to = tissueMotion(states[phases[b]!]!);
      const follow: [number, number][] = [];
      const stay: [number, number][] = [];
      for (const k of muscle[a]!) {
        const x = k % r.w;
        const y = (k - x) / r.w;
        const p = screenToPlane({ x, y }, layout);
        const at = plane.origin.map((o, c) => o + p.lateral * plane.lateral[c]! + p.depth * plane.depth[c]!) as unknown as Vec3;
        const d = sub(to.toMoved(from.toRest(at)), plane.origin);
        const s = planeToScreen({ lateral: dot(d, plane.lateral), depth: dot(d, plane.depth) }, layout);
        // muscle in both pictures, there and here
        if (!muscle[b]!.has(2 * Math.round(s.y / 2) * r.w + 2 * Math.round(s.x / 2)) || !muscle[b]!.has(k)) continue;
        const [g0, there, here] = [grain[a]!(x, y), grain[b]!(s.x, s.y), grain[b]!(x, y)];
        if (Number.isNaN(g0 + there + here)) continue;
        follow.push([g0, there]);
        stay.push([g0, here]);
      }
      const what = `phases ${phases[a]} and ${phases[b]}: with the tissue ${correlation(follow).toFixed(2)}, at the same place ${correlation(stay).toFixed(2)}, ${follow.length} points`;
      console.log(id, what);
      expect(follow.length, what).toBeGreaterThan(300);
      expect(correlation(follow), what).toBeGreaterThan(0.5);
      expect(correlation(follow), what).toBeGreaterThan(correlation(stay) + 0.2);
    }
    expect(errors).toEqual([]);
  });
}

/** Count the frames in which the picture and what is painted on it change, together and one without the other. */
async function watch(page: Page, poses: readonly ProbePose[]): Promise<{ together: number; pictureOnly: number; overlayOnly: number }> {
  return page.evaluate(async (poses) => {
    const { echo } = (window as unknown as W).__echoview;
    const read = document.createElement('canvas');
    read.width = echo.element.width;
    read.height = echo.element.height;
    const g = read.getContext('2d', { willReadFrequently: true })!;
    const print = (c: HTMLCanvasElement): number => {
      g.clearRect(0, 0, read.width, read.height);
      g.drawImage(c, 0, 0);
      const d = new Uint32Array(g.getImageData(0, 0, read.width, read.height).data.buffer);
      let hash = 0;
      for (const v of d) hash = (Math.imul(hash, 31) + v) | 0;
      return hash;
    };
    const next = (): Promise<number> => new Promise((f) => requestAnimationFrame(f));
    const count = { together: 0, pictureOnly: 0, overlayOnly: 0 };
    let under = print(echo.under);
    let over = print(echo.element);
    const until = performance.now() + 3500;
    for (let i = 0; performance.now() < until; i++) {
      const pose = poses[Math.floor(i / 6)];
      if (pose && i % 6 === 0) echo.setPose(pose);
      await next();
      const u = print(echo.under);
      const o = print(echo.element);
      if (u !== under && o !== over) count.together++;
      else if (u !== under) count.pictureOnly++;
      else if (o !== over) count.overlayOnly++;
      under = u;
      over = o;
    }
    return count;
  }, poses);
}

test('labels and highlight never lead or trail the picture, while the probe moves and while the heart beats', async ({ page }) => {
  // the worker's answers come late, so anything painted ahead of its picture shows for many frames
  await timeLook(page, 120);
  const errors = await open(page);
  await page.evaluate(() => (window as unknown as W).__echoview.echo.setOptions({ labels: true, highlight: 'lv-cavity' }));
  await page.waitForTimeout(300);
  const home = viewPreset('a4c').pose;
  const moving = await watch(page, Array.from({ length: 200 }, (_, i) => tiltPose(home, 8 * Math.sin(i / 3))));
  expect(moving.together).toBeGreaterThan(4);
  expect(moving).toMatchObject({ pictureOnly: 0, overlayOnly: 0 });
  await page.evaluate(async () => {
    const { beat } = (window as unknown as W).__echoview;
    beat.start();
    await beat.ready();
  });
  const beating = await watch(page, []);
  expect(beating.together).toBeGreaterThan(4);
  expect(beating).toMatchObject({ pictureOnly: 0, overlayOnly: 0 });
  expect(errors).toEqual([]);
});

test('labels switched off are gone at once, also while the next picture is still being drawn', async ({ page }) => {
  await timeLook(page, 1500);
  const errors = await open(page);
  const r = await page.evaluate((pose) => {
    const { echo } = (window as unknown as W).__echoview;
    const labels = (): number => (echo.state() as unknown as { labels: number }).labels;
    echo.setOptions({ labels: true });
    echo.renderNow();
    const before = labels();
    // as a quiz question does: another picture (grey, here), and no labels
    echo.setPose(pose);
    echo.setOptions({ labels: false, colour: false });
    echo.renderNow();
    return { before, after: labels(), look: echo.state().look };
  }, viewPreset('a4c').pose);
  expect(r.before).toBeGreaterThan(0);
  expect(r).toMatchObject({ after: 0, look: false });
  expect(errors).toEqual([]);
});

test('a picture that comes back after the views were swapped does not bring the old size back', async ({ page }) => {
  await timeLook(page, 400);
  const errors = await open(page);
  const widths = await page.evaluate(async (pose) => {
    const app = (window as unknown as W & { __echoview: { swap(): void } }).__echoview;
    const { echo } = app;
    echo.setPose(pose);
    await echo.settled();
    echo.renderNow(); // this picture is being drawn for the large view
    // no frame between the swap and the small view's own slice
    const frame = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    app.swap();
    echo.setPose(pose);
    await echo.settled();
    window.requestAnimationFrame = frame;
    echo.renderNow();
    const seen = new Set<number>();
    const until = performance.now() + 1500;
    while (performance.now() < until) {
      seen.add(echo.element.width / echo.element.clientWidth);
      await new Promise((f) => setTimeout(f, 10));
    }
    return [...seen];
  }, viewPreset('a4c').pose);
  expect(widths).toEqual([2]);
  expect(errors).toEqual([]);
});
