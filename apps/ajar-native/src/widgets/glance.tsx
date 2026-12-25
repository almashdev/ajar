import type { HomeWidget } from '@almash/kit/native-app/glance';
// The phone builds use glance.ios.tsx and glance.android.tsx; anything else has no widget.
const none: HomeWidget | null = null;
export default none as HomeWidget | null;
