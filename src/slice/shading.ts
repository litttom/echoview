import type { TissueKind } from '../core';

/**
 * Stylised echo shading (plan step B3): how bright a part looks on the image.
 * - `blood`: cavities, lumens and effusions, near black (fluid barely reflects).
 * - `tissue`: myocardium, vessel walls, chest wall, liver: mid-grey speckle.
 * - `bright`: valves, pericardium, bone: strong reflectors.
 * - `air`: lung: a dim haze (air scatters the beam; no anatomy behind it).
 */
export type Shade = 'blood' | 'tissue' | 'bright' | 'air';

const BRIGHT = /valve|leaflet|pericardium|sternum/;
const AIR = /^lung-/;

export function shadeOf(part: { readonly id: string; readonly kind: TissueKind }): Shade {
  if (part.kind === 'blood' || part.kind === 'fluid') return 'blood';
  if (BRIGHT.test(part.id)) return 'bright';
  if (AIR.test(part.id)) return 'air';
  return 'tissue';
}

/**
 * Peak grey level per shade (0-255). Speckle multiplies every pixel by a
 * factor in [SPECKLE_MIN, 1], so each region's pixels stay in a band that
 * tells the shades apart (tests rely on it): blood ≤ 14, tissue 75-150,
 * bright ≥ 127, air 50-100.
 */
export const SHADE_LEVEL: Readonly<Record<Shade, number>> = Object.freeze({
  blood: 14,
  tissue: 150,
  bright: 255,
  air: 100,
});
export const SPECKLE_MIN = 0.5;

/** How strongly "Color" tints tissue towards its part colour (luminance kept). */
export const TINT = 0.55;

/**
 * Fill colour of a region before speckle: its shade's grey, tinted towards the
 * part colour at the same luminance when `colour` is on (blood stays grey).
 */
export function fillColour(shade: Shade, partColour: string, colour: boolean): string {
  const L = SHADE_LEVEL[shade];
  if (!colour || shade === 'blood') return `rgb(${L},${L},${L})`;
  const n = parseInt(partColour.replace('#', ''), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const lum = 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! || 1;
  const c = rgb.map((v) => Math.min(255, Math.round((1 - TINT) * L + TINT * v * (L / lum))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
