// The app's components come from the kit (REQ-094, build once). Screens import from here so a brand change stays in one place.
export { Badge, Button, Card, Empty, Enter, Field, H1, H2, Note, P, Photo, Pressy, Reveal, Row, Screen, Sheet, Skeleton, success } from '@almash/kit/native-app/ui';
export { ThemeProvider as KitThemeProvider, useTheme } from '@almash/kit/native-app/theme';
import { createElement, type ReactNode } from 'react';
import { ThemeProvider as KitTheme } from '@almash/kit/native-app/theme';
import { theme } from './theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  return createElement(KitTheme, { theme }, children);
}
