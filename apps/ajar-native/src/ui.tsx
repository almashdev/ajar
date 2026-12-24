// The app's components come from the kit (REQ-094, build once). Screens import from here so a brand change stays in one place.
export { Badge, Button, Card, Empty, Enter, Field, H1, H2, Note, P, Photo, Pressy, Reveal, Row, Sheet, Skeleton, success } from '@almash/kit/native-app/ui';
export { ThemeProvider as KitThemeProvider, useTheme } from '@almash/kit/native-app/theme';
import type { ReactNode } from 'react';
import { ThemeProvider as KitTheme } from '@almash/kit/native-app/theme';
import { theme } from './theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  return <KitTheme theme={theme}>{children}</KitTheme>;
}
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { Screen as KitScreen } from '@almash/kit/native-app/ui';

/** The app's own screens keep a readable width on a tablet, like the pages the server describes. */
export const Screen = ({ children, ...p }: ComponentProps<typeof KitScreen>) => <KitScreen {...p}><View style={{ width: '100%', maxWidth: 688, alignSelf: 'center', gap: 16 }}>{children}</View></KitScreen>;
