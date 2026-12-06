// REQ-075: the pure part of button-motion.tsx (kept apart so the unit test runs without a bundler).
/** How far a primary button leans toward the pointer, in px: at most 3 across and 2 up (a 6 by 4 range over the button). */
export function magnet(dx: number, dy: number, width: number, height: number): { x: number; y: number } {
  if (!(width > 0) || !(height > 0)) return { x: 0, y: 0 };
  const c = (v: number) => Math.max(-0.5, Math.min(0.5, v));
  return { x: Number((c(dx / width - 0.5) * 6).toFixed(1)), y: Number((c(dy / height - 0.5) * 4).toFixed(1)) };
}
