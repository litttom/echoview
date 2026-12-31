import type { ScreenPoint } from '../core';
import type { EchoItem, EchoLayout, EchoName, ScreenPolygon } from './image';
import { sectorPath } from './image';
import { fillColour, SPECKLE_MIN, type Shade } from './shading';

/**
 * Canvas 2D painter for the echo image (plan step B3). One solid fill per S1
 * region in S1's painting order (grey by shade, tinted when "Color" is on),
 * then a single speckle pass multiplied over the sector, then labels. Solid
 * fills plus one pattern pass keep the raster cost low where 2D canvas is
 * software-rendered. No WebGL: the 3D scene's draw-call and triangle budget
 * is untouched.
 */

export interface PaintOptions {
  readonly labels: boolean;
  readonly colour: boolean;
  /**
   * Part id to highlight (M1): overlaid in its part colour with a white
   * outline, and its label drawn first, also when `labels` is off.
   */
  readonly highlight?: string | null;
  /** Overlay colour of the highlight instead of the part's own (Q1: the part colour would give the answer away). */
  readonly highlightColour?: string | undefined;
  /** Whether the highlighted part's label is drawn when `labels` is off (default true). Q1: the quiz highlights without naming. */
  readonly highlightLabel?: boolean;
  /** Paint the ultrasound look (`src/look`) where it can be drawn, instead of the plain image. */
  readonly look?: boolean;
}

/** Opacity of the part-colour overlay on a highlighted region. */
export const HIGHLIGHT_ALPHA = 0.5;

const TILE = 128;

/** Small deterministic PRNG (mulberry32), so the speckle is the same on every load. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Speckle field in [0, 1], one value per tile pixel, smeared laterally like
 * real speckle (wider than tall) and wrapping so the tile repeats seamlessly.
 */
function speckleField(): Float32Array {
  const rnd = prng(0xec40);
  const raw = new Float32Array(TILE * TILE);
  for (let i = 0; i < raw.length; i++) raw[i] = rnd();
  const out = new Float32Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const at = (dx: number) => raw[y * TILE + ((x + dx + TILE) % TILE)]!;
      out[y * TILE + x] = (at(-1) + 2 * at(0) + at(1)) / 4;
    }
  }
  return out;
}

let tile: HTMLCanvasElement | undefined;

/** The speckle tile: grey factors in [SPECKLE_MIN, 1] (built once per page). */
function speckleTile(): HTMLCanvasElement {
  if (tile) return tile;
  const field = speckleField();
  const c = document.createElement('canvas');
  c.width = TILE;
  c.height = TILE;
  const g = c.getContext('2d')!;
  const img = g.createImageData(TILE, TILE);
  for (let i = 0; i < field.length; i++) {
    const v = Math.round(255 * (SPECKLE_MIN + (1 - SPECKLE_MIN) * field[i]!));
    img.data[4 * i] = v;
    img.data[4 * i + 1] = v;
    img.data[4 * i + 2] = v;
    img.data[4 * i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  tile = c;
  return c;
}

function ringTo(path: Path2D, ring: readonly ScreenPoint[]): void {
  if (ring.length < 3) return;
  path.moveTo(ring[0]!.x, ring[0]!.y);
  for (let i = 1; i < ring.length; i++) path.lineTo(ring[i]!.x, ring[i]!.y);
  path.closePath();
}

/** One path per region: every polygon's outer ring and holes (wound the other way, so filled by winding). */
export function regionPath(polygons: readonly ScreenPolygon[]): Path2D {
  const path = new Path2D();
  for (const p of polygons) {
    ringTo(path, p.outer);
    for (const h of p.holes) ringTo(path, h);
  }
  return path;
}

/** What `paintEcho` needs per region, built once per slice and layout. */
export interface PreparedItem {
  readonly item: EchoItem;
  readonly path: Path2D;
}

export function prepareItems(items: readonly EchoItem[]): PreparedItem[] {
  return items.map((item) => ({ item, path: regionPath(item.polygons) }));
}

/**
 * Paint one frame into `g` (its transform already maps CSS px to device px).
 * Returns the number of labels drawn; their part ids are appended to `drawn`.
 * `under`: the ultrasound look lies under this canvas, so the regions are left clear.
 * `names`: what to name in a loop, instead of just `items`.
 */
export function paintEcho(
  g: CanvasRenderingContext2D,
  layout: EchoLayout,
  items: readonly PreparedItem[],
  o: PaintOptions,
  drawn: string[] = [],
  under = false,
  names?: readonly EchoName[],
): number {
  const { width: w, height: h } = layout.viewport;
  g.clearRect(0, 0, w, h);
  const sector = new Path2D();
  ringTo(sector, sectorPath(layout));
  if (!under) {
    g.fillStyle = '#000';
    g.fill(sector);
  }

  g.save();
  g.clip(sector);
  if (!under) {
    for (const { item, path } of items) {
      g.fillStyle = fillColour(item.shade, item.colour, o.colour);
      g.fill(path, 'nonzero');
    }
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = g.createPattern(speckleTile(), 'repeat') ?? '#bfbfbf';
    g.fill(sector);
    g.globalCompositeOperation = 'source-over';
  }
  const hi = o.highlight ? items.find((p) => p.item.partId === o.highlight) : undefined;
  if (hi) {
    g.globalAlpha = HIGHLIGHT_ALPHA;
    g.fillStyle = o.highlightColour ?? hi.item.colour;
    g.fill(hi.path, 'nonzero');
    g.globalAlpha = 1;
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.stroke(hi.path);
  }
  g.restore();

  // sector edge, depth ticks every 2 cm on the right, index-marker dot right of the apex
  g.strokeStyle = 'rgba(255,255,255,0.3)';
  g.lineWidth = 1;
  g.stroke(sector);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let mm = 20; mm <= layout.sector.depthMm; mm += 20) {
    g.fillRect(w - 7, layout.apex.y + mm * layout.pxPerMm - 0.5, 4, 1);
  }
  g.fillStyle = '#4fc3f7';
  g.beginPath();
  g.arc(layout.apex.x + 18, layout.apex.y + 6, 3, 0, 2 * Math.PI);
  g.fill();

  if (o.labels) return paintLabels(g, layout, names ?? items.map((p) => p.item), drawn, hi?.item.partId);
  return hi && o.highlightLabel !== false ? paintLabels(g, layout, [hi.item], drawn, hi.item.partId) : 0;
}

/** A plain notice in place of the image, for a pose that could not be sliced; one line per text, shrunk to fit the inset. */
export function paintUnavailable(g: CanvasRenderingContext2D, w: number, h: number, lines: readonly string[]): void {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#e8eaee';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const font = (px: number): string => `600 ${px}px system-ui, -apple-system, sans-serif`;
  g.font = font(16);
  const widest = Math.max(...lines.map((l) => g.measureText(l).width));
  const px = Math.min(16, (16 * (w - 12)) / widest);
  g.font = font(px);
  lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * px * 1.5));
}

const LABEL_PRIORITY: Readonly<Record<Shade, number>> = { blood: 0, bright: 1, tissue: 2, air: 3 };

/**
 * The order labels are tried in, shared by the echo image and the 3D scene
 * (M1) so both name the same structures: the highlighted part first, then
 * those that stay on the image all through the beat, and among them
 * chambers and vessels, valves, walls, lung; only regions whose anchor lies
 * in the sector.
 */
export function labelOrder<T extends { readonly partId: string; readonly shade: Shade; readonly inSector: boolean; readonly passing?: boolean }>(
  items: readonly T[],
  first?: string | null,
): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .filter((p) => p.item.inSector)
    .sort(
      (a, b) =>
        Number(b.item.partId === first) - Number(a.item.partId === first) ||
        Number(a.item.passing ?? false) - Number(b.item.passing ?? false) ||
        LABEL_PRIORITY[a.item.shade] - LABEL_PRIORITY[b.item.shade] ||
        a.i - b.i,
    )
    .map((p) => p.item);
}

/**
 * Labels at S1's anchors, greedily: chambers and vessels first, then valves,
 * walls, lung; a label that would overlap one already drawn is left out, and
 * labels are kept inside the canvas. Returns the number drawn.
 */
function paintLabels(
  g: CanvasRenderingContext2D,
  layout: EchoLayout,
  items: readonly (EchoItem & Partial<EchoName>)[],
  drawn: string[],
  first?: string,
): number {
  const before = drawn.length;
  const { width: w, height: h } = layout.viewport;
  g.font = '600 11px system-ui, -apple-system, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.fillStyle = '#fff';
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const item of labelOrder(items, first)) {
    const half = g.measureText(item.label).width / 2 + 2;
    const x = Math.min(w - half, Math.max(half, item.anchor.x));
    const box = { x0: x - half, y0: item.anchor.y - 8, x1: x + half, y1: item.anchor.y + 8 };
    if (box.y0 < 0 || box.y1 > h) continue;
    if (placed.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) continue;
    placed.push(box);
    if (item.absent) continue;
    drawn.push(item.partId);
    g.strokeText(item.label, x, item.anchor.y);
    g.fillText(item.label, x, item.anchor.y);
  }
  return drawn.length - before;
}
