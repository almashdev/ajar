// The academy's pictures (kit learn; reference platform release 50, 4201): the "See it" lesson every section ends with.
// A flow is an inline SVG in two layouts (across on a wide screen, down on a phone, so it reads at 320 px); Do and Do
// not pairs and icon lists use the kit icon set; an annotated screen is a lazy, sized webp with numbered pins and a
// legend. Every figure has an accessible name (its alt text); icons inside are decorative. No browser script.
import type { CSSProperties } from 'react';
import { ICONS } from './icons.ts';
import type { Visual } from './types.ts';

type Kind<K extends Visual['kind']> = Extract<Visual, { kind: K }>;
const path = (name: string) => ICONS[name] ?? ICONS.check!;

/** Words wrapped into lines of at most n characters (a long word stays whole). */
export function wrapLabel(s: string, n: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}
const mid = (s: string) => `lrm${[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36)}`;

function Glyph({ name, x, y, size }: { name: string; x: number; y: number; size: number }) {
  return <svg x={x} y={y} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path(name)} /></svg>;
}

export function FlowSvg({ v }: { v: Kind<'flow'> }) {
  const n = v.steps.length;
  const id = mid(v.heading + v.alt);
  const cw = 150, ch = 128, rh = 78;
  return (
    <figure className="lr-vis lr-vis--flow">
      <figcaption className="lr-vis__head">{v.heading}</figcaption>
      <svg className="lr-flow lr-flow--across" viewBox={`0 0 ${n * cw} ${ch}`} role="img" aria-label={v.alt} focusable="false">
        {v.steps.map((s, i) => {
          const cx = i * cw + cw / 2;
          return (
            <g key={i}>
              {i > 0 && <path d={`M${cx - cw + 36} 40H${cx - 36}`} className="lr-flow__line" markerEnd={`url(#${id}a)`} />}
              <circle cx={cx} cy={40} r={26} className="lr-flow__node" />
              <Glyph name={s.icon} x={cx - 13} y={27} size={26} />
              <text x={cx} y={88} textAnchor="middle" className="lr-flow__label">{wrapLabel(s.label, 17).slice(0, 3).map((l, k) => <tspan key={k} x={cx} dy={k === 0 ? 0 : 15}>{l}</tspan>)}</text>
              <text x={cx - 22} y={18} className="lr-flow__num" textAnchor="middle">{i + 1}</text>
            </g>
          );
        })}
        <defs><marker id={`${id}a`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1L9 5L1 9" className="lr-flow__head" /></marker></defs>
      </svg>
      <svg className="lr-flow lr-flow--down" viewBox={`0 0 300 ${n * rh}`} role="img" aria-label={v.alt} focusable="false">
        {v.steps.map((s, i) => {
          const cy = i * rh + 36;
          const lines = wrapLabel(s.label, 27).slice(0, 3);
          return (
            <g key={i}>
              {i > 0 && <path d={`M34 ${cy - rh + 24}V${cy - 24}`} className="lr-flow__line" markerEnd={`url(#${id}d)`} />}
              <circle cx={34} cy={cy} r={22} className="lr-flow__node" />
              <Glyph name={s.icon} x={22} y={cy - 12} size={24} />
              <text x={72} y={cy - (lines.length - 1) * 7 + 5} className="lr-flow__label">{lines.map((l, k) => <tspan key={k} x={72} dy={k === 0 ? 0 : 15}>{l}</tspan>)}</text>
            </g>
          );
        })}
        <defs><marker id={`${id}d`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1L9 5L1 9" className="lr-flow__head" /></marker></defs>
      </svg>
    </figure>
  );
}

function Mark({ ok }: { ok: boolean }) {
  return <svg className={`lr-mark ${ok ? 'lr-mark--ok' : 'lr-mark--no'}`} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ok ? ICONS.check : ICONS.x} /></svg>;
}

export function DoDont({ v }: { v: Kind<'dodont'> }) {
  return (
    <figure className="lr-vis lr-vis--dodont" aria-label={v.alt}>
      <figcaption className="lr-vis__head">{v.heading}</figcaption>
      <div className="lr-dd">
        {v.pairs.map((p, i) => (
          <div className="lr-dd__pair" key={i} style={{ ['--i' as string]: i } as CSSProperties}>
            <p className="lr-dd__do"><Mark ok /><span><b>Do</b> {p.do}</span></p>
            <p className="lr-dd__dont"><Mark ok={false} /><span><b>Do not</b> {p.dont}</span></p>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function IconList({ v }: { v: Kind<'icons'> }) {
  return (
    <figure className="lr-vis lr-vis--icons" aria-label={v.alt}>
      <figcaption className="lr-vis__head">{v.heading}</figcaption>
      <ul className="lr-ic">
        {v.items.map((it, i) => (
          <li key={i} style={{ ['--i' as string]: i } as CSSProperties}>
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={path(it.icon)} /></svg>
            <span>{it.text}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** A screen with its pins numbered over it and the legend under it: lazy and sized (no layout jump). */
export function Pic({ v }: { v: Kind<'pic'> }) {
  return (
    <figure className="lr-vis lr-vis--pic">
      <figcaption className="lr-vis__head">{v.heading}</figcaption>
      <div className="lr-pic" style={{ ['--ar' as string]: v.w / v.h } as CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a static webp from /academy, lazy and sized */}
        <img src={v.src} alt={v.alt} width={v.w} height={v.h} loading="lazy" decoding="async" className="lr-pic__img" />
        {v.pins?.map((p) => <span key={p.n} className="lr-pin" style={{ left: `${p.x}%`, top: `${p.y}%` }} aria-hidden="true">{p.n}</span>)}
      </div>
      {(v.pins?.length || v.text) ? <ol className="lr-legend">{v.pins?.map((p) => <li key={p.n}><span className="lr-legend__n" aria-hidden="true">{p.n}</span>{p.label}</li>)}{v.text && <li className="lr-legend__text">{v.text}</li>}</ol> : null}
    </figure>
  );
}

export function VisualView({ v }: { v: Visual }) {
  switch (v.kind) {
    case 'flow': return <FlowSvg v={v} />;
    case 'dodont': return <DoDont v={v} />;
    case 'icons': return <IconList v={v} />;
    case 'pic': return <Pic v={v} />;
    default: return null;
  }
}
