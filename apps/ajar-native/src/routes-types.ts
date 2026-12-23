import { createElement, type ComponentType } from 'react';

/** A website route pattern and the screen that draws it. A path with no entry is drawn by the generic ViewScreen. */
export type Screen = ComponentType<{ path: string }>;
export type Route = [string, Screen];
/** Screens load on first use (require at render), so route tables import under node --test. */
// The screen is loaded once: a new component on every render would unmount it and lose what was typed.
export function lazy(load: () => Screen): Screen {
  let loaded: Screen | undefined;
  return function Lazy(p) { loaded ??= load(); return createElement(loaded, p); };
}
