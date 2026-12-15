/**
 * Throwaway debug page (plan step S1): any pose's slice as flat coloured
 * polygons, screen convention from src/core (apex top, marker side right).
 * Run: `npx vite debug`, then open the printed URL.
 */
import {
  DEFAULT_SECTOR,
  isInSector,
  planeFromPose,
  planeToScreen,
  screenToPlane,
  sectorScreenLayout,
  validateParts,
  type Part,
  type PlanePoint,
  type SectorScreenLayout,
} from '../src/core';
import { pickRegion, sliceParts, type Slice } from '../src/slice/geometry';
import { demoParts } from './demo-parts';
import { DEFAULT_VIEW, MAX_ELEVATION, poseOfView, viewFromHash, viewToHash, type DebugView } from './view-state';

/** A1's model, if it has landed: any export of src/anatomy/index.ts that is (or returns) an array of parts. */
const anatomyModules = import.meta.glob('../src/anatomy/index.ts');

const isPart = (x: unknown): x is Part =>
  typeof x === 'object' && x !== null && typeof (x as Part).id === 'string' && typeof (x as Part).mesh === 'object';
const asParts = (x: unknown): Part[] | undefined => (Array.isArray(x) && x.length > 0 && x.every(isPart) ? x : undefined);

async function loadAnatomy(): Promise<{ parts: Part[]; from: string } | string> {
  const load = Object.values(anatomyModules)[0];
  if (!load) return 'src/anatomy/index.ts does not exist yet (A1)';
  const mod = (await load()) as Record<string, unknown>;
  for (const [name, value] of Object.entries(mod)) {
    const direct = asParts(value);
    if (direct) return { parts: direct, from: name };
    if (typeof value === 'function' && value.length === 0) {
      try {
        const made = asParts((value as () => unknown)());
        if (made) return { parts: made, from: `${name}()` };
      } catch {
        /* not a parts factory */
      }
    }
  }
  return 'src/anatomy/index.ts exports no array of parts (or zero-argument function returning one)';
}

const RANGES: Record<Exclude<keyof DebugView, 'source'>, [number, number, string]> = {
  x: [-150, 150, 'x (mm, + left)'],
  y: [-50, 250, 'y (mm, + posterior)'],
  z: [-100, 250, 'z (mm, + superior)'],
  azimuth: [-180, 180, 'beam azimuth (°, + left)'],
  elevation: [-MAX_ELEVATION, MAX_ELEVATION, 'beam elevation (°, + head)'],
  rotation: [-180, 180, 'marker rotation (°)'],
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('slice');
const controls = $<HTMLDivElement>('controls');
const info = $<HTMLDivElement>('info');
const sourceSel = $<HTMLSelectElement>('source');
const outside = $<HTMLInputElement>('outside');
const labels = $<HTMLInputElement>('labels');

let view: DebugView = viewFromHash(location.hash);
let parts: Part[] = demoParts();
let partIssues: string[] = [];
let sourceNote = '';
let slice: Slice | undefined;
let layout: SectorScreenLayout | undefined;
let hover: PlanePoint | undefined;
/** Bumped on every source load, so a slow load that a later choice overtook is dropped. */
let loadGeneration = 0;

const inputs = new Map<string, HTMLInputElement[]>();
for (const [key, [min, max, label]] of Object.entries(RANGES)) {
  const row = document.createElement('label');
  row.innerHTML = `<span>${label}</span>`;
  const range = Object.assign(document.createElement('input'), { type: 'range', min, max, step: 1 });
  const num = Object.assign(document.createElement('input'), { type: 'number', step: 'any' });
  for (const el of [range, num]) {
    el.addEventListener('input', () => {
      const n = Number(el.value);
      if (Number.isFinite(n)) setView({ ...view, [key]: n });
    });
  }
  row.append(range, num);
  controls.append(row);
  inputs.set(key, [range, num]);
}
sourceSel.addEventListener('change', () => setView({ ...view, source: sourceSel.value }));
outside.addEventListener('change', draw);
labels.addEventListener('change', draw);
window.addEventListener('hashchange', () => setView(viewFromHash(location.hash), false));
window.addEventListener('resize', draw);
canvas.addEventListener('pointermove', (e) => {
  if (!layout) return;
  const r = canvas.getBoundingClientRect();
  hover = screenToPlane({ x: e.clientX - r.left, y: e.clientY - r.top }, layout);
  draw();
});
canvas.addEventListener('pointerleave', () => {
  hover = undefined;
  draw();
});
$<HTMLButtonElement>('reset').addEventListener('click', () => setView({ ...DEFAULT_VIEW, source: view.source }));

async function setView(v: DebugView, writeHash = true): Promise<void> {
  const sourceChanged = v.source !== view.source || !slice;
  view = v;
  if (writeHash) history.replaceState(null, '', viewToHash(v));
  for (const [key, els] of inputs) for (const el of els) if (document.activeElement !== el) el.value = String(v[key as keyof DebugView]);
  if (sourceChanged) {
    sourceSel.value = v.source;
    const gen = ++loadGeneration;
    if (v.source === 'anatomy') {
      const r = await loadAnatomy();
      if (gen !== loadGeneration) return;
      if (typeof r === 'string') {
        parts = [];
        sourceNote = r;
      } else {
        parts = r.parts;
        sourceNote = `${r.parts.length} parts from src/anatomy/index.ts → ${r.from}`;
      }
    } else {
      parts = demoParts();
      sourceNote = `${parts.length} test solids (debug/demo-parts.ts)`;
    }
    partIssues = validateParts(parts);
  }
  try {
    slice = sliceParts(parts, planeFromPose(poseOfView(view)));
  } catch (e) {
    slice = undefined;
    sourceNote = `cannot slice: ${(e as Error).message}`;
  }
  draw();
}

function sectorPath(ctx: CanvasRenderingContext2D, l: SectorScreenLayout): void {
  const half = (DEFAULT_SECTOR.angleDeg / 2) * (Math.PI / 180);
  const r = DEFAULT_SECTOR.depthMm * l.pxPerMm;
  ctx.beginPath();
  ctx.moveTo(l.apex.x, l.apex.y);
  // screen angle: depth down (+y), marker side right (+x)
  ctx.arc(l.apex.x, l.apex.y, r, Math.PI / 2 + half, Math.PI / 2 - half, true);
  ctx.closePath();
}

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const l = sectorScreenLayout({ width: w, height: h - 8 }, DEFAULT_SECTOR);
  layout = l;
  const toS = (p: PlanePoint) => planeToScreen(p, l);

  const paint = (alpha: number) => {
    if (!slice) return;
    ctx.globalAlpha = alpha;
    for (const r of slice.regions) {
      ctx.beginPath();
      for (const poly of r.polygons) {
        for (const ring of [poly.outer, ...poly.holes]) {
          ring.forEach((p, i) => {
            const s = toS(p);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.closePath();
        }
      }
      ctx.fillStyle = r.colour;
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  if (outside.checked) paint(0.25);
  ctx.save();
  sectorPath(ctx, l);
  ctx.fillStyle = '#111';
  ctx.fill();
  ctx.clip();
  paint(1);
  ctx.restore();
  sectorPath(ctx, l);
  ctx.strokeStyle = '#666';
  ctx.stroke();
  ctx.fillStyle = '#9ad';
  ctx.font = '12px system-ui';
  ctx.textAlign = 'right';
  ctx.fillText('marker ▶', w - 8, 16);

  if (slice && labels.checked) {
    ctx.textAlign = 'center';
    ctx.font = '12px system-ui';
    for (const r of slice.regions) {
      if (!outside.checked && !isInSector(r.anchor, DEFAULT_SECTOR)) continue;
      const s = toS(r.anchor);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(r.label, s.x, s.y);
      ctx.fillStyle = '#fff';
      ctx.fillText(r.label, s.x, s.y);
    }
  }
  const picked = slice && hover ? pickRegion(slice, hover) : undefined;
  if (hover && picked) {
    const s = toS(hover);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ff0';
    ctx.fillText(`${picked.label} (${picked.partId}, ${picked.kind})`, s.x + 10, s.y - 10);
  }

  const pose = poseOfView(view);
  const f = (v: readonly number[]) => `[${v.map((c) => c.toFixed(2)).join(', ')}]`;
  const regions = slice?.regions ?? [];
  info.innerHTML = `
    <p>${esc(sourceNote)}</p>
    <p>apex ${f(pose.position)} · beam ${f(pose.beam)} · marker ${f(pose.marker)}${
      hover ? ` · cursor lateral ${hover.lateral.toFixed(1)}, depth ${hover.depth.toFixed(1)} mm` : ''
    }</p>
    <ul>${regions
      .map(
        (r) =>
          `<li><i style="background:${r.colour}"></i>${esc(r.label)} <small>${esc(r.partId)} · ${r.kind} · ${r.polygons.length} polygon(s), ${r.polygons.reduce(
            (n, p) => n + p.holes.length,
            0,
          )} hole(s)</small></li>`,
      )
      .join('')}</ul>
    ${[...partIssues, ...(slice?.warnings ?? [])].map((x) => `<p class="warn">${esc(x)}</p>`).join('')}`;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

void setView(view);
