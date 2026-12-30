import { classifyPointer, TAP_SLOP_PX, type PointerSample } from './gestures';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface PointerHandlers {
  /** A tap at element-local CSS px. */
  onTap?(x: number, y: number): void;
  /**
   * One-finger drag step, CSS px since the last step (only after the tap slop
   * is exceeded), with where the finger is and where it went down.
   */
  onDrag?(dx: number, dy: number, at: Point, down: Point): void;
  /** The drag is over: the finger was lifted, or a second one joined. */
  onDragEnd?(): void;
  /** Two-finger pinch step: ratio of the new finger distance to the last one (>1 = spread). */
  onPinch?(ratio: number): void;
}

/**
 * Turn raw pointer events on `el` into tap / drag / pinch, per the gesture
 * map's thresholds. The element should have `touch-action: none` so the
 * browser does not scroll or zoom the page. Returns an unbind function.
 */
export function bindPointer(el: HTMLElement, h: PointerHandlers): () => void {
  const active = new Map<number, { x: number; y: number }>();
  let down: PointerSample | null = null;
  let travel = 0;
  let dragging = false;
  let multi = false;
  let lastPinch = 0;

  const local = (e: PointerEvent): { x: number; y: number } => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchDistance = (): number => {
    const [a, b] = [...active.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const endDrag = (): void => {
    if (dragging) h.onDragEnd?.();
    dragging = false;
  };

  const onDown = (e: PointerEvent): void => {
    el.setPointerCapture?.(e.pointerId);
    const p = local(e);
    active.set(e.pointerId, p);
    if (active.size === 1) {
      down = { ...p, t: e.timeStamp };
      travel = 0;
      multi = false;
    } else {
      multi = true;
      endDrag();
      lastPinch = pinchDistance();
    }
  };
  const onMove = (e: PointerEvent): void => {
    const prev = active.get(e.pointerId);
    if (!prev || !down) return;
    const p = local(e);
    active.set(e.pointerId, p);
    if (active.size >= 2) {
      const d = pinchDistance();
      if (lastPinch > 0 && d > 0) h.onPinch?.(d / lastPinch);
      lastPinch = d;
      return;
    }
    if (multi) return;
    travel = Math.max(travel, Math.hypot(p.x - down.x, p.y - down.y));
    if (!dragging && travel >= TAP_SLOP_PX) dragging = true;
    if (dragging) h.onDrag?.(p.x - prev.x, p.y - prev.y, p, down);
  };
  const onUp = (e: PointerEvent): void => {
    if (!active.has(e.pointerId)) return;
    const p = local(e);
    active.delete(e.pointerId);
    endDrag();
    if (active.size > 0) {
      lastPinch = 0;
      return;
    }
    if (down && !multi && e.type === 'pointerup') {
      const kind = classifyPointer(down, { ...p, t: e.timeStamp }, travel);
      if (kind === 'tap') h.onTap?.(p.x, p.y);
    }
    down = null;
  };

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
  };
}
