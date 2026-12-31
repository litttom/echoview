import { DEFAULT_SECTOR, END_DIASTOLE, END_SYSTOLE, isInSector, planeFromPose, planeToScreen, screenToPlane, type HeartState, type PlanePoint, type ProbePose, type SectorSettings, type Vec3 } from '../core';
import type { Slice, SliceRegion } from './geometry';
import { echoDrawList, echoLayout, pickEcho, type EchoItem, type EchoLayout, type EchoName } from './image';
import { labelPlaces } from './labels';
import { labelOrder, paintEcho, paintUnavailable, prepareItems, type PaintOptions, type PreparedItem } from './paint';
import type { Shade } from './shading';
import { createSlicer, type LoopRequest } from './slicer';
import { createHeartSource, type HeartSource } from './source';
import { createLookLayer } from '../look';

/** What the shell and tests see of the echo image. */
export interface EchoView {
  readonly element: HTMLCanvasElement;
  /** The ultrasound look (`src/look`): goes right before `element` in the same box. */
  readonly under: HTMLCanvasElement;
  /** Show the slice of this pose (sliced off the main thread; painted when it arrives). */
  setPose(pose: ProbePose, sector?: SectorSettings): void;
  /** Paint now instead of at the next animation frame (benchmark, tests). */
  renderNow(): void;
  /** Resolves once the newest pose asked for has been sliced. */
  settled(): Promise<void>;
  /**
   * K1: play the heart through these states instead of showing it at rest;
   * `null` returns to the rest heart. Each pose is then sliced in every state,
   * the one `showFrame` is at first.
   */
  setLoop(states: readonly HeartState[] | null): void;
  /** Show the slice of loop state `i`; until it is there the last one stays. */
  showFrame(i: number): void;
  /** Resolves once the newest pose has been sliced in every state of the loop. */
  looped(): Promise<void>;
  /**
   * How much of the loop is there, what the last whole one took, and the
   * memory it holds (estimate). `buildMs` is the builder's own work;
   * `wallMs` runs from the pose to the last slice, drawing in between included.
   */
  loop(): { frames: number; buildMs: number; wallMs: number; bytes: number };
  /** The topmost part under a point, CSS px relative to the canvas; nothing outside the sector. */
  pick(x: number, y: number): EchoPick | undefined;
  setOptions(o: Partial<PaintOptions>): void;
  /**
   * Q1: what a point (CSS px relative to the canvas) is on the shown image:
   * the image-plane point (mm), the slice painted and the pose it was sliced
   * for. `undefined` before the first paint.
   */
  planeAt(x: number, y: number): EchoPlaneHit | undefined;
  /** Q1: where an image-plane point (mm) is on the canvas, CSS px; `undefined` before the first paint. */
  screenAt(q: PlanePoint): { x: number; y: number } | undefined;
  /**
   * The structures this slice labels, in the echo image's label order
   * (`labelOrder`: highlight first, only in-sector anchors), placed in the
   * patient frame at their S1 anchors on the scan plane. M1: the 3D scene
   * names the same structures on its fan; each view then leaves out labels
   * that would overlap at its own size.
   */
  labelPoints(): EchoLabelPoint[];
  /** Called after every paint; returns an unsubscribe function. */
  onPaint(listener: () => void): () => void;
  /** Plain-data snapshot for tests and the benchmark. */
  state(): EchoState;
}

export interface EchoPlaneHit {
  readonly point: PlanePoint;
  readonly slice: Slice;
  readonly pose: ProbePose;
  readonly sector: SectorSettings;
}

export interface EchoPick {
  readonly partId: string;
  readonly label: string;
  readonly shade: Shade;
}

export interface EchoLabelPoint {
  readonly partId: string;
  readonly label: string;
  readonly colour: string;
  /** Patient frame, mm. */
  readonly point: Vec3;
  /** Only other phases of the beat show it: keep its place free, do not name it. */
  readonly absent: boolean;
}

export interface EchoState {
  /** Pose of the slice on screen; `null` before the first slice arrives and after a failed one. */
  readonly pose: ProbePose | null;
  /** The newest pose could not be sliced: the image says so instead of showing an older slice. */
  readonly failed: boolean;
  readonly regions: { partId: string; shade: Shade; anchor: { x: number; y: number }; inSector: boolean }[];
  /** Labels drawn in the last frame. */
  readonly labels: number;
  /** Part ids of those labels, in drawing order. */
  readonly labelIds: string[];
  /** The highlighted part id, if any. */
  readonly highlight: string | null;
  /** The loop state on screen; `null` for the rest heart. */
  readonly frame: number | null;
  readonly frames: number;
  /** Slices received so far. */
  readonly slices: number;
  /** The builder's time for the last slice, ms (worker or main thread). */
  readonly sliceMs: number;
  readonly inWorker: boolean;
  /** Device pixels per CSS pixel of the canvas (capped at 2: real phones rasterise this). */
  readonly pixelRatio: number;
  /** The ultrasound look of this very slice is on screen (false while it is being drawn, off, or not possible). */
  readonly look: boolean;
}

/** Canvas resolution cap: 2 device px per CSS px keeps the raster cost small at DPR 3. */
export const MAX_PIXEL_RATIO = 2;

/** A cut point kept for playing: in the slice, on the screen and in a `Path2D`, about 50 + 50 + 20 bytes. */
const BYTES_PER_POINT = 120;

const ECHO_LABEL = 'Echo image: the scan plane through the heart';
/** Shown in place of the image when a slice fails (F3). */
export const UNAVAILABLE_TEXT: readonly string[] = ['This image could not be drawn.', 'Move the probe a little.'];

/**
 * The 2D echo image (plan step B3): S1's slice of the heart model at the
 * probe pose, shaded (speckled myocardium, dark blood, bright valves and
 * pericardium), masked to the sector and drawn with C0's screen convention
 * (apex top centre, index-marker side right). With `look` on, the regions are
 * drawn by `src/look` on the canvas `under` this one, which then holds only
 * highlight, outline and labels. Paints on demand, at most once
 * per animation frame; slicing runs in a worker so pose changes never block
 * the main thread.
 */
export function mountEcho(
  initialPose: ProbePose,
  source: HeartSource = createHeartSource(),
  sector: SectorSettings = DEFAULT_SECTOR,
): EchoView {
  const canvas = document.createElement('canvas');
  canvas.className = 'view-canvas';
  canvas.dataset['content'] = 'echo';
  canvas.dataset['markerSide'] = 'right';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', ECHO_LABEL);

  let options: PaintOptions = { labels: true, colour: true };
  interface Asked {
    readonly pose: ProbePose;
    readonly sector: SectorSettings;
    /** The heart's state in each slice; `null` for the rest heart. */
    readonly states: readonly HeartState[] | null;
    readonly since: number;
    /** Slices so far, by loop state. */
    readonly slices: Map<number, Slice>;
    /** Where each structure is named; a loop has one place for all its phases. */
    places: ReadonlyMap<string, PlanePoint>;
    /** The slices at end-diastole and end-systole, once both are there: what they show is what a loop names. */
    ends: readonly [Slice, Slice] | null;
    buildMs: number;
  }
  let pose = initialPose;
  let states: readonly HeartState[] | null = null;
  let at = 0;
  /** The loop states nearest end-diastole and end-systole: they settle where the names stand. */
  let ends: readonly [number, number] = [0, 0];
  let whole = { buildMs: 0, wallMs: 0 };
  let shown: { slice: Slice; frame: number; of: Asked } | null = null;
  const requested = new Map<number, Asked>();
  let failed = false;
  let slices = 0;
  let sliceMs = 0;
  let frames = 0;
  let labels = 0;
  let labelIds: string[] = [];
  const paintListeners = new Set<() => void>();
  let ratio = 1;
  const lookLayer = createLookLayer({
    picture({ slice, layout }) {
      // the labels of this picture, not of the slice that has arrived meanwhile (R3-2); a new size paints when its own picture is there
      const c = drawings.get(slice);
      if (c && c.layout === layout && c.w === canvas.clientWidth && c.h === canvas.clientHeight) paint(c, true);
    },
    changed: () => request(),
  });
  /** The last frame left the regions to the look under it. */
  let lookUnder = false;
  /** What the last frame showed, and with which options. */
  let painted: { readonly of: Drawing | null; readonly options: PaintOptions } | undefined;
  // draw list and paths of each slice of the pose on screen, for the layout it was last drawn in
  interface Drawing {
    readonly slice: Slice;
    readonly w: number;
    readonly h: number;
    readonly layout: EchoLayout;
    readonly items: EchoItem[];
    readonly prepared: PreparedItem[];
    /** What is named: `items`, and in a loop those that only other phases show. */
    readonly names: EchoName[];
  }
  let drawings = new WeakMap<Slice, Drawing>();
  // the beats of a loop share every region that breathing leaves alone, and its path
  const paths = new WeakMap<SliceRegion, { w: number; h: number; drawn: PreparedItem }>();
  const prepare = (slice: Slice, layout: EchoLayout, w: number, h: number): PreparedItem[] =>
    slice.regions.map((r) => {
      let p = paths.get(r);
      if (!p || p.w !== w || p.h !== h) {
        p = { w, h, drawn: prepareItems(echoDrawList({ ...slice, regions: [r] }, layout))[0]! };
        paths.set(r, p);
      }
      return p.drawn;
    });

  /** The request a reply answers; forgets every older one. */
  const take = (seq: number): Asked | undefined => {
    for (const k of requested.keys()) if (k < seq) requested.delete(k);
    return requested.get(seq);
  };
  const setFailed = (f: boolean): void => {
    if (f === failed) return;
    failed = f;
    canvas.setAttribute('aria-label', f ? UNAVAILABLE_TEXT.join(' ') : ECHO_LABEL);
  };
  const slicer = createSlicer(
    source,
    (r) => {
      const req = take(r.seq);
      if (!req) return;
      slices++;
      sliceMs = r.ms;
      req.slices.set(r.frame, r.slice);
      req.buildMs += r.ms;
      if (req.states) {
        const [diastole, systole] = ends.map((i) => req.slices.get(i));
        if (diastole && systole && ends.includes(r.frame)) {
          req.places = labelPlaces(diastole, systole);
          req.ends = [diastole, systole];
          drawings = new WeakMap();
          request();
        } else if (req.places.size === 0) req.places = new Map(r.slice.regions.map((x) => [x.partId, x.anchor]));
      }
      if (states && req.slices.size === states.length) whole = { buildMs: req.buildMs, wallMs: performance.now() - req.since };
      // a new pose shows its first slice; its later ones wait for their turn
      if (shown?.of === req && r.frame !== at) return;
      setFailed(false);
      shown = { slice: r.slice, frame: r.frame, of: req };
      request();
    },
    (f) => {
      console.error(`EchoView: slicing failed: ${f.error}`);
      const req = take(f.seq);
      // a newer pose is on its way: keep the last image until it arrives; one failed phase leaves the others
      if ([...requested.keys()].some((k) => k > f.seq) || (shown && shown.of === req)) return;
      // never leave an older slice standing for a pose it does not show
      setFailed(true);
      shown = null;
      request();
    },
  );

  /** What to name on an image of a loop: its own structures, and those it lacks but either end of the beat has. */
  const namesOf = (items: readonly EchoItem[], of: Asked, layout: EchoLayout): EchoName[] => {
    const { ends } = of;
    if (!ends) return items.map((item) => ({ ...item, absent: false, passing: false }));
    const [d, s] = ends.map((x) => new Set(x.regions.map((r) => r.partId)));
    const passing = (id: string): boolean => !(d!.has(id) && s!.has(id));
    const here = new Set(items.map((i) => i.partId));
    const others = new Map(ends.flatMap((x) => x.regions).filter((r) => !here.has(r.partId)).map((r) => [r.partId, { ...r, polygons: [] }]));
    const absent = echoDrawList({ plane: ends[0].plane, regions: [...others.values()], warnings: [] }, layout).map((item) => {
      const place = of.places.get(item.partId);
      return { ...item, ...(place ? { anchor: planeToScreen(place, layout), inSector: isInSector(place, of.sector) } : {}), absent: true, passing: passing(item.partId) };
    });
    return [...items.map((item) => ({ ...item, absent: false, passing: passing(item.partId) })), ...absent];
  };

  const current = (): Drawing | null => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!shown || w === 0 || h === 0) return null;
    const { slice, of } = shown;
    let c = drawings.get(slice);
    if (!c || c.w !== w || c.h !== h) {
      const layout = echoLayout({ width: w, height: h }, of.sector);
      const prepared = prepare(slice, layout, w, h).map((p) => {
        const place = of.places.get(p.item.partId);
        return place ? { ...p, item: { ...p.item, anchor: planeToScreen(place, layout), inSector: isInSector(place, of.sector) } } : p;
      });
      const items = prepared.map((p) => p.item);
      c = { slice, w, h, layout, items, prepared, names: namesOf(items, of, layout) };
      drawings.set(slice, c);
    }
    return c;
  };

  const pixelRatio = (): number => Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);

  const draw = (): void => {
    const c = current();
    if (!c) {
      if (!failed || canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
      lookLayer.hide();
      paint(null, false);
      return;
    }
    if (!options.look) {
      lookLayer.hide();
      paint(c, false);
      return;
    }
    const { slice, layout } = c;
    const look = lookLayer.draw({ slice, state: shown?.of.states?.[shown.frame], layout, scale: pixelRatio(), colour: options.colour });
    if (look !== 'coming') paint(c, look === 'shown');
    // while a picture is coming, the labels and highlight of its slice wait for it (`picture` above), but a new size or
    // a change of what to show does not: a quiz question must lose its labels at once
    else if (painted?.of?.w !== c.w || painted.of.h !== c.h) paint(c, true);
    else if (painted.options !== options) paint(painted.of, lookUnder);
  };

  /** Paint this canvas now: a slice, over its look when `under`, or the notice that there is none. */
  const paint = (c: Drawing | null, under: boolean): void => {
    const w = c?.w ?? canvas.clientWidth;
    const h = c?.h ?? canvas.clientHeight;
    ratio = pixelRatio();
    const pw = Math.round(w * ratio);
    const ph = Math.round(h * ratio);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(pw / w, 0, 0, ph / h, 0, 0);
    labelIds = [];
    lookUnder = under;
    painted = { of: c, options };
    if (c) {
      labels = paintEcho(g, c.layout, c.prepared, options, labelIds, under, c.names);
    } else {
      labels = 0;
      paintUnavailable(g, w, h, UNAVAILABLE_TEXT);
    }
    frames++;
    for (const l of paintListeners) l();
  };

  let queued = 0;
  const request = (): void => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      draw();
    });
  };
  new ResizeObserver(request).observe(canvas);

  const setPose = (p: ProbePose, s: SectorSettings = sector): void => {
    pose = p;
    sector = s;
    const loop: LoopRequest | undefined = states ? { states, at, soon: ends } : undefined;
    const seq = slicer.request(planeFromPose(p), loop);
    requested.set(seq, { pose: p, sector: s, states: loop ? loop.states : null, since: performance.now(), slices: new Map(), places: new Map(), ends: null, buildMs: 0 });
  };
  setPose(initialPose);

  return {
    element: canvas,
    under: lookLayer.element,
    setPose,
    renderNow() {
      // a paint queued for the next frame would only repeat this one
      if (queued) cancelAnimationFrame(queued);
      queued = 0;
      draw();
    },
    settled: () => slicer.settled(),
    setLoop(next) {
      if (next === states) return;
      states = next && next.length > 0 ? next : null;
      at = 0;
      const nearest = (phase: number): number => (states ?? []).reduce((best, s, i, all) => (Math.abs(s.cardiac - phase) < Math.abs(all[best]!.cardiac - phase) ? i : best), 0);
      ends = [nearest(END_DIASTOLE), nearest(END_SYSTOLE)];
      whole = { buildMs: 0, wallMs: 0 };
      setPose(pose);
    },
    showFrame(i) {
      at = i;
      const slice = shown?.of.states ? shown.of.slices.get(i) : undefined;
      if (!shown || !slice || slice === shown.slice) return;
      shown = { slice, frame: i, of: shown.of };
      request();
    },
    looped: () => slicer.looped(),
    loop() {
      const held = states && shown?.of.states ? [...shown.of.slices.values()] : [];
      const cut = [...new Set(held.flatMap((s) => s.regions))];
      const points = cut.reduce((k, r) => k + r.polygons.reduce((m, p) => m + p.outer.length + p.holes.reduce((x, h) => x + h.length, 0), 0), 0);
      return { frames: held.length, ...whole, bytes: points * BYTES_PER_POINT };
    },
    pick(x, y) {
      const c = current();
      if (!c) return undefined;
      const r = pickEcho(c.slice, c.layout, { x, y });
      if (!r) return undefined;
      return { partId: r.partId, label: r.label, shade: c.items.find((i) => i.partId === r.partId)!.shade };
    },
    planeAt(x, y) {
      const c = current();
      if (!c || !shown) return undefined;
      return { point: screenToPlane({ x, y }, c.layout), slice: c.slice, pose: shown.of.pose, sector: shown.of.sector };
    },
    screenAt(q) {
      const c = current();
      return c ? planeToScreen(q, c.layout) : undefined;
    },
    setOptions(o) {
      options = { ...options, ...o };
      request();
    },
    labelPoints() {
      const c = current();
      if (!c) return [];
      const { origin: o, lateral: l, depth: d } = c.slice.plane;
      const known = [...c.slice.regions, ...(shown?.of.ends ?? []).flatMap((s) => s.regions)];
      return labelOrder(c.names, options.highlight).flatMap((item) => {
        const r = known.find((x) => x.partId === item.partId);
        if (!r) return [];
        const { lateral: a, depth: b } = shown?.of.places.get(r.partId) ?? r.anchor;
        const point: Vec3 = [o[0] + a * l[0] + b * d[0], o[1] + a * l[1] + b * d[1], o[2] + a * l[2] + b * d[2]];
        return [{ partId: r.partId, label: r.label, colour: r.colour, point, absent: item.absent }];
      });
    },
    onPaint(listener) {
      paintListeners.add(listener);
      return () => paintListeners.delete(listener);
    },
    state() {
      const c = current();
      return {
        pose: shown?.of.pose ?? null,
        failed,
        regions: (c?.items ?? []).map((i) => ({ partId: i.partId, shade: i.shade, anchor: { ...i.anchor }, inSector: i.inSector })),
        labels,
        labelIds: [...labelIds],
        highlight: options.highlight ?? null,
        frame: shown?.of.states ? shown.frame : null,
        frames,
        slices,
        sliceMs,
        inWorker: source.inWorker,
        pixelRatio: ratio,
        look: lookUnder && lookLayer.shown(),
      };
    },
  };
}
