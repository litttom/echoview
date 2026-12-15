/**
 * A slice as a standalone SVG, drawn the way the S1 debug page draws it
 * (debug/main.ts): same slicer, same screen layout (apex top centre, index
 * marker on the right), region colours with a faint white outline, labels at
 * the slice's anchors, sector clip. For docs/views-reference.md.
 */
import { DEFAULT_SECTOR, isInSector, planeToScreen, sectorScreenLayout, type PlanePoint, type SectorSettings } from '../core';
import type { Slice } from '../slice/geometry';

export interface SliceSvgOptions {
  readonly width?: number;
  readonly height?: number;
  readonly sector?: SectorSettings;
  readonly title?: string;
  /** Labels to leave out (e.g. the chest, which fills the sector). */
  readonly hideLabels?: readonly string[];
  /** Thumbnail: no labels, title or marker text, whole-pixel coordinates (small output). */
  readonly thumbnail?: boolean;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
type Pt = { x: number; y: number };

/** Ramer-Douglas-Peucker: drop points within `tol` px of the simplified outline (thumbnails only). */
function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const pa = pts[a]!, pb = pts[b]!;
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    let best = -1, far = tol;
    for (let i = a + 1; i < b; i++) {
      const q = pts[i]!;
      const d = len > 1e-9 ? Math.abs(dy * (q.x - pa.x) - dx * (q.y - pa.y)) / len : Math.hypot(q.x - pa.x, q.y - pa.y);
      if (d > far) { far = d; best = i; }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

export function sliceToSvg(slice: Slice, o: SliceSvgOptions = {}): string {
  const thumb = o.thumbnail ?? false;
  const n = thumb ? (v: number) => Math.round(v).toString() : (v: number) => (Math.round(v * 10) / 10).toString();
  const w = o.width ?? 480;
  const h = o.height ?? 400;
  const sector = o.sector ?? DEFAULT_SECTOR;
  const top = o.title && !thumb ? 22 : 0;
  const l = sectorScreenLayout({ width: w, height: h - 8 - top }, sector);
  const toS = (p: PlanePoint) => {
    const s = planeToScreen(p, l);
    return { x: s.x, y: s.y + top };
  };
  const half = (sector.angleDeg / 2) * (Math.PI / 180);
  const r = sector.depthMm * l.pxPerMm;
  const ax = l.apex.x;
  const ay = l.apex.y + top;
  // screen: depth down, marker side right; arc from the left edge to the right edge
  const left = { x: ax - r * Math.sin(half), y: ay + r * Math.cos(half) };
  const right = { x: ax + r * Math.sin(half), y: ay + r * Math.cos(half) };
  const sectorD = `M${n(ax)} ${n(ay)}L${n(left.x)} ${n(left.y)}A${n(r)} ${n(r)} 0 0 0 ${n(right.x)} ${n(right.y)}Z`;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="system-ui, sans-serif" font-size="12">`);
  out.push(`<rect width="${w}" height="${h}" fill="#000"/>`);
  out.push(`<defs><clipPath id="sector"><path d="${sectorD}"/></clipPath></defs>`);
  if (o.title && !thumb) out.push(`<text x="8" y="16" fill="#ddd" font-size="13">${esc(o.title)}</text>`);
  out.push(`<path d="${sectorD}" fill="#111"/>`);
  out.push('<g clip-path="url(#sector)">');
  for (const reg of slice.regions) {
    const d = reg.polygons
      .flatMap((poly) => [poly.outer, ...poly.holes])
      .map((ring) => {
        const screen = ring.map(toS);
        const pts = (thumb ? simplify(screen, 0.6) : screen).map((s) => `${n(s.x)} ${n(s.y)}`).filter((q, i, a) => i === 0 || q !== a[i - 1]);
        return pts.map((q, i) => `${i === 0 ? 'M' : 'L'}${q}`).join('') + 'Z';
      })
      .join('');
    out.push(thumb
      ? `<path d="${d}" fill="${reg.colour}" fill-rule="evenodd"/>`
      : `<path d="${d}" fill="${reg.colour}" fill-rule="evenodd" stroke="rgba(255,255,255,0.35)" stroke-width="1"><title>${esc(reg.label)} (${esc(reg.partId)})</title></path>`);
  }
  out.push('</g>');
  out.push(`<path d="${sectorD}" fill="none" stroke="#666"/>`);
  if (thumb) {
    out.push('</svg>');
    return out.join('') + '\n';
  }
  out.push(`<text x="${w - 8}" y="${top + 16}" fill="#9ad" text-anchor="end">marker ▶</text>`);
  const hide = new Set(o.hideLabels ?? []);
  for (const reg of slice.regions) {
    if (hide.has(reg.partId) || !isInSector(reg.anchor, sector)) continue;
    const s = toS(reg.anchor);
    out.push(`<text x="${n(s.x)}" y="${n(s.y)}" text-anchor="middle" fill="#fff" stroke="rgba(0,0,0,0.8)" stroke-width="3" paint-order="stroke">${esc(reg.label)}</text>`);
  }
  out.push('</svg>');
  return out.join('\n') + '\n';
}
