import { describe, expect, it } from 'vitest';
import { classifyPointer, TAP_MAX_MS, TAP_SLOP_PX, VIEW_GESTURES, viewAction } from '../../src/app/gestures';

describe('gesture map', () => {
  it('main echo view takes taps only', () => {
    expect(viewAction('main', 'echo', 'tap')).toBe('highlight');
    expect(viewAction('main', 'echo', 'drag')).toBe('none');
    expect(viewAction('main', 'echo', 'pinch')).toBe('none');
  });
  it('the 3D scene orbits on drag wherever it is', () => {
    expect(viewAction('main', 'scene', 'drag')).toBe('orbit');
    expect(viewAction('inset', 'scene', 'drag')).toBe('orbit');
    expect(viewAction('main', 'scene', 'pinch')).toBe('zoom');
  });
  it('a tap on the inset swaps, whatever it shows', () => {
    expect(viewAction('inset', 'echo', 'tap')).toBe('swap');
    expect(viewAction('inset', 'scene', 'tap')).toBe('swap');
  });
  it('only the scene orbits or zooms', () => {
    for (const slot of ['main', 'inset'] as const) {
      expect(VIEW_GESTURES[slot].echo.drag).toBe('none');
      expect(VIEW_GESTURES[slot].echo.pinch).toBe('none');
    }
  });
  it('is frozen', () => {
    expect(Object.isFrozen(VIEW_GESTURES.main.echo)).toBe(true);
  });
});

describe('classifyPointer', () => {
  const down = { x: 100, y: 100, t: 0 };
  it('short and still is a tap', () => {
    expect(classifyPointer(down, { x: 103, y: 104, t: 120 }, 5)).toBe('tap');
  });
  it('moving past the slop is a drag, even if it ends near the start', () => {
    expect(classifyPointer(down, { x: 100, y: 100, t: 120 }, TAP_SLOP_PX)).toBe('drag');
    expect(classifyPointer(down, { x: 100 + TAP_SLOP_PX, y: 100, t: 50 }, 0)).toBe('drag');
  });
  it('still but held too long is a press, not a tap', () => {
    expect(classifyPointer(down, { x: 100, y: 100, t: TAP_MAX_MS + 1 }, 0)).toBe('press');
    expect(classifyPointer(down, { x: 100, y: 100, t: TAP_MAX_MS }, 0)).toBe('tap');
  });
});
