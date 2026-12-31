import {
  DEFAULT_SECTOR,
  isInSector,
  planeToScreen,
  screenToPlane,
  sectorScreenLayout,
  type PlanePoint,
  type ScreenPoint,
  type SectorScreenLayout,
  type SectorSettings,
  type TissueKind,
  type Viewport,
} from '../core';
import { pickRegion, type Slice, type SliceRegion } from './geometry';
import { shadeOf, type Shade } from './shading';

/**
 * The echo image as data (plan step B3): S1's slice mapped to the screen with
 * C0's convention (apex top centre, depth down, marker side right). Pure, so
 * tests check it against S1 directly; `paint.ts` draws it on a canvas.
 */

/** Where the sector sits in a canvas, and which sector it is. */
export interface EchoLayout extends SectorScreenLayout {
  readonly viewport: Viewport;
  readonly sector: SectorSettings;
}

/** One region's polygon in CSS pixels: outer ring and holes (windings as S1's, mirrored on screen). */
export interface ScreenPolygon {
  readonly outer: ScreenPoint[];
  readonly holes: ScreenPoint[][];
}

export interface EchoItem {
  readonly partId: string;
  readonly label: string;
  readonly colour: string;
  readonly kind: TissueKind;
  readonly shade: Shade;
  readonly polygons: ScreenPolygon[];
  /** S1's label anchor on screen. */
  readonly anchor: ScreenPoint;
  /** Whether the anchor lies inside the sector (only then is the label drawn). */
  readonly inSector: boolean;
}

/**
 * What is named while the heart beats (R2): every structure of the loop, so
 * that names do not take each other's places from phase to phase.
 */
export interface EchoName extends EchoItem {
  /** Not on the image in this phase: its place is kept free. */
  readonly absent: boolean;
  /** Leaves the scan plane during the beat: gives way to those that stay. */
  readonly passing: boolean;
}

/** Room left above and below the sector, CSS px (the marker dot sits in the top band). */
export function echoPadding(v: Viewport): number {
  return Math.min(8, v.height * 0.05);
}

/** The largest sector that fits the viewport with C0's convention, the apex just below the top edge. */
export function echoLayout(v: Viewport, sector: SectorSettings = DEFAULT_SECTOR): EchoLayout {
  const pad = echoPadding(v);
  const inner = sectorScreenLayout({ width: v.width, height: Math.max(0, v.height - 2 * pad) }, sector);
  return { apex: { x: inner.apex.x, y: inner.apex.y + pad }, pxPerMm: inner.pxPerMm, viewport: v, sector };
}

/** The sector outline on screen: apex, then the arc from the left edge to the right edge. */
export function sectorPath(l: EchoLayout, segments = 48): ScreenPoint[] {
  const half = (Math.min(l.sector.angleDeg, 180) / 2) * (Math.PI / 180);
  const pts: ScreenPoint[] = [planeToScreen({ lateral: 0, depth: 0 }, l)];
  for (let i = 0; i <= segments; i++) {
    const a = -half + (2 * half * i) / segments;
    pts.push(planeToScreen({ lateral: l.sector.depthMm * Math.sin(a), depth: l.sector.depthMm * Math.cos(a) }, l));
  }
  return pts;
}

const toScreen = (ring: readonly PlanePoint[], l: EchoLayout): ScreenPoint[] => ring.map((q) => planeToScreen(q, l));

/** S1's regions, in S1's painting order, mapped to the screen and shaded. */
export function echoDrawList(slice: Slice, l: EchoLayout): EchoItem[] {
  return slice.regions.map((r) => ({
    partId: r.partId,
    label: r.label,
    colour: r.colour,
    kind: r.kind,
    shade: shadeOf({ id: r.partId, kind: r.kind }),
    polygons: r.polygons.map((p) => ({ outer: toScreen(p.outer, l), holes: p.holes.map((h) => toScreen(h, l)) })),
    anchor: planeToScreen(r.anchor, l),
    inSector: isInSector(r.anchor, l.sector),
  }));
}

/** The topmost region under a screen point (CSS px), or nothing outside the sector. */
export function pickEcho(slice: Slice, l: EchoLayout, p: ScreenPoint): SliceRegion | undefined {
  const q = screenToPlane(p, l);
  if (!isInSector(q, l.sector)) return undefined;
  return pickRegion(slice, q);
}
