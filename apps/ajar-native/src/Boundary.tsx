import { Component, type ReactNode } from 'react';
import { Button, H1, P, Screen } from './ui';

// A mistake in one screen never closes the app: that screen says so and offers to try again, the tabs and Back still work.
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <Screen><H1>This screen stopped</H1><P>Your account and your rentals are safe. Try it again, or go back.</P><Button title="Try again" onPress={() => this.setState({ failed: false })} /></Screen>;
  }
}
type Handler = (e: unknown, fatal?: boolean) => void;
/** An error outside a screen (a timer, a tap) would close a store build of the app. It is logged and the app stays open. */
export function keepOpen(): void {
  const g = globalThis as { ErrorUtils?: { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void }; __DEV__?: boolean };
  if (!g.ErrorUtils || g.__DEV__) return;
  const before = g.ErrorUtils.getGlobalHandler();
  g.ErrorUtils.setGlobalHandler((e) => before(e, false));
}
