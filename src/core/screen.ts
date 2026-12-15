import type { PlanePoint, SectorSettings } from './sector';

/** A drawing area in CSS pixels, origin top-left, y down. */
export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** How the sector sits in a viewport: apex position and scale. */
export interface SectorScreenLayout {
  readonly apex: ScreenPoint;
  readonly pxPerMm: number;
}

/**
 * Screen convention (adult TTE, plan §4): sector apex at the top centre,
 * depth increasing downwards, the index-marker side on screen right.
 * The scale is the largest that fits the whole sector (depth and width).
 */
export function sectorScreenLayout(v: Viewport, s: SectorSettings): SectorScreenLayout {
  const half = Math.min(s.angleDeg / 2, 90) * (Math.PI / 180);
  const width = 2 * s.depthMm * Math.sin(half);
  const extentDown = s.depthMm; // the arc's lowest point is on the beam axis
  const pxPerMm = Math.min(v.height / extentDown, v.width / width);
  return { apex: { x: v.width / 2, y: 0 }, pxPerMm };
}

export function planeToScreen(q: PlanePoint, l: SectorScreenLayout): ScreenPoint {
  return { x: l.apex.x + q.lateral * l.pxPerMm, y: l.apex.y + q.depth * l.pxPerMm };
}

export function screenToPlane(p: ScreenPoint, l: SectorScreenLayout): PlanePoint {
  return { lateral: (p.x - l.apex.x) / l.pxPerMm, depth: (p.y - l.apex.y) / l.pxPerMm };
}
