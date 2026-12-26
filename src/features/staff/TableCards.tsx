'use client';
import { useEffect } from 'react';

// The kit draws its own tables (academy setup, reply channels, lead dashboard), and the member's account pages draw plain ones. This gives them what our Table writes on the
// server (a guide's table has the kit's own): the column's name on each cell, so a phone shows a row as a card with labels (ajar.css, table[data-cards]).
export function TableCards() {
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    const label = () => main.querySelectorAll<HTMLTableElement>('table:not(.tbl[data-cards], .gd-table, .prefs, .hours)').forEach((t) => {
      const head = [...(t.tHead?.rows[0]?.cells ?? [])].map((c) => (c.textContent ?? '').trim());
      if (!head.length) return;
      t.dataset.cards = ''; t.setAttribute('role', 'table');
      for (const b of t.tBodies) for (const r of b.rows) { r.setAttribute('role', 'row'); [...r.cells].forEach((c, i) => {
        const words = (c.textContent ?? '').trim(), live = !!c.querySelector('button, input, select, textarea, a, img');
        c.setAttribute('role', 'cell'); c.dataset.label = head[i] ?? '';
        c.toggleAttribute('data-wide', i === 0 || c.colSpan > 1 || live || words.length > 24 || /\S{16,}/.test(words));
        c.toggleAttribute('data-none', !words && !live && !c.childElementCount);
      }); }
    });
    label();
    const seen = new MutationObserver(label);
    seen.observe(main, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, []);
  return null;
}
