'use client';
import { useEffect, useState } from 'react';

// Grid or list (YP-04). The choice is remembered in this browser and survives a reload; filters and the page stay as
// they are because nothing navigates.
const KEY = 'ajar.view';
export function ViewToggle({ target }: { target: string }) {
  const [view, setView] = useState<'grid' | 'list'>('grid');
  useEffect(() => { try { const v = localStorage.getItem(KEY); if (v === 'list') setView('list'); } catch { /* private mode */ } }, []);
  useEffect(() => {
    document.getElementById(target)?.classList.toggle('list', view === 'list');
    try { localStorage.setItem(KEY, view); } catch { /* private mode */ }
  }, [view, target]);
  return (
    <div className="views" role="group" aria-label="View">
      <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>Grid</button>
      <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
    </div>
  );
}
