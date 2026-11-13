'use client';
import { useEffect, useSyncExternalStore } from 'react';

// Grid or list (YP-04). The choice is remembered in this browser and survives a reload; filters and the page stay as
// they are because nothing navigates.
const KEY = 'ajar.view', EVENT = 'ajar:view';
type View = 'grid' | 'list';
const read = (): View => { try { return localStorage.getItem(KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };
const subscribe = (fn: () => void) => { window.addEventListener(EVENT, fn); window.addEventListener('storage', fn); return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', fn); }; };
const choose = (v: View) => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } window.dispatchEvent(new Event(EVENT)); };

export function ViewToggle({ target }: { target: string }) {
  const view = useSyncExternalStore<View>(subscribe, read, () => 'grid');
  useEffect(() => { document.getElementById(target)?.classList.toggle('list', view === 'list'); }, [view, target]);
  return (
    <div className="views" role="group" aria-label="View">
      <button type="button" aria-pressed={view === 'grid'} onClick={() => choose('grid')}>Grid</button>
      <button type="button" aria-pressed={view === 'list'} onClick={() => choose('list')}>List</button>
    </div>
  );
}
