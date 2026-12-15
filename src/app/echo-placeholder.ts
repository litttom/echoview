import { DEFAULT_SECTOR, planeToScreen, sectorScreenLayout, type SectorSettings } from '../core';

/**
 * Placeholder for the 2D echo image (B3 replaces it): an empty sector drawn
 * with C0's screen convention (apex top centre, marker side right).
 */
export function createEchoPlaceholder(sector: SectorSettings = DEFAULT_SECTOR): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'view-canvas';
  canvas.dataset['content'] = 'echo';
  canvas.setAttribute('aria-label', 'Echo image (placeholder)');
  const draw = (): void => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const pad = Math.min(8, h * 0.05);
    const layout = sectorScreenLayout({ width: w, height: h - 2 * pad }, sector);
    const offset = { x: 0, y: pad };
    const half = (sector.angleDeg / 2) * (Math.PI / 180);
    const apex = planeToScreen({ lateral: 0, depth: 0 }, layout);
    g.beginPath();
    g.moveTo(apex.x + offset.x, apex.y + offset.y);
    const steps = 32;
    for (let i = 0; i <= steps; i++) {
      const a = -half + (2 * half * i) / steps;
      const p = planeToScreen(
        { lateral: sector.depthMm * Math.sin(a), depth: sector.depthMm * Math.cos(a) },
        layout,
      );
      g.lineTo(p.x + offset.x, p.y + offset.y);
    }
    g.closePath();
    g.fillStyle = '#0d0d0d';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 1;
    g.stroke();
    // Index-marker dot, screen right of the apex (C0 convention).
    g.fillStyle = '#4fc3f7';
    g.beginPath();
    g.arc(apex.x + 18, apex.y + offset.y + 8, 3, 0, 2 * Math.PI);
    g.fill();
  };
  new ResizeObserver(draw).observe(canvas);
  return canvas;
}
