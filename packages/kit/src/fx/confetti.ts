// Confetti on a throwaway canvas: pieces fall for about 2 seconds, then the canvas is removed. Brand colours come from
// the caller. Does nothing with reduced motion. One canvas, fixed, pointer-events none, so it never shifts layout.

export interface ConfettiOpts { colors?: string[]; count?: number; /** origin as fractions of the viewport (default centre, a little above the middle) */ x?: number; y?: number }

/** Reduced motion: the system setting, or the site's Pause animations control (html[data-motion="reduced"]). */
export function reducedMotion(): boolean {
  try { return (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) || ['reduced', 'off'].includes(document.documentElement.dataset.motion ?? ''); } catch { return false; }
}

/** The pieces' starting state: a pure function so it can be tested. */
export function pieces(count: number, colors: string[], rand: () => number = Math.random) {
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (rand() - 0.5) * 1.6, v = 6 + rand() * 9;
    return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 6 + rand() * 6, h: 3 + rand() * 4, r: rand() * 6.28, vr: (rand() - 0.5) * 0.4, c: colors[i % colors.length]! };
  });
}

export function confetti(o: ConfettiOpts = {}): void {
  if (typeof document === 'undefined' || reducedMotion()) return;
  const colors = o.colors?.length ? o.colors : ['#ffffff', '#ffd23f', '#3ddc97', '#4ea8ff', '#ff6b6b'];
  const cv = document.createElement('canvas');
  const dpr = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000';
  document.body.appendChild(cv);
  const x = cv.getContext('2d');
  if (!x) { cv.remove(); return; }
  x.scale(dpr, dpr);
  const ox = W * (o.x ?? 0.5), oy = H * (o.y ?? 0.45);
  const ps = pieces(o.count ?? 90, colors).map((p) => ({ ...p, px: ox, py: oy }));
  const start = performance.now();
  const frame = (now: number) => {
    const t = now - start;
    x.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.vy += 0.28; p.vx *= 0.992; p.px += p.vx; p.py += p.vy; p.r += p.vr;
      x.save(); x.translate(p.px, p.py); x.rotate(p.r);
      x.globalAlpha = Math.max(0, 1 - Math.max(0, t - 1400) / 700);
      x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); x.restore();
    }
    if (t < 2100) requestAnimationFrame(frame); else cv.remove();
  };
  requestAnimationFrame(frame);
}
