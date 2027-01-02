import { askRow } from '@almash/kit/native-app/row-first';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, View, type HostInstance } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ViewScreen as KitViewScreen } from '@almash/kit/native-app/ViewScreen';
import type { ViewDoc } from '@almash/kit/native-app/view';
import { views } from './session';
import { PageOf, sendForm, uploads } from './uploads';
import { go } from './nav';
import { adapt } from './adapt';
import { PagePath, useLook } from './leads';
import { blocks } from './blocks';

/** False inside a tab that is not the one on the screen. */
export const TabShown = createContext(true);
const AWAY_MS = 30_000;
/** Named one by one: in a browser an edge left out of a list would count as wanted. */
const SIDES = { top: 'off', bottom: 'off', left: 'additive', right: 'additive' } as const;
const isDoc = (x: unknown): x is ViewDoc => !!x && typeof x === 'object' && Array.isArray((x as ViewDoc).blocks);
/** The server's pages, with the parts a phone draws better changed on the way in (src/adapt.ts). */
const pages: typeof views = {
  post: views.post,
  get: async <T,>(path: string) => {
    const r = await views.get<T>(path);
    if (r.ok) return isDoc(r.data) ? { ...r, data: adapt(r.data) as T } : r;
    return isDoc(r.doc) ? { ...r, doc: adapt(r.doc) } : r;
  }
};

// The one screen every website page and portal screen renders through (REQ-094): the kit's ViewScreen, wired to Ajar.
// It keeps clear of the notch when the phone is on its side and of the keyboard, and reads the page again when the person
// comes back to it (from another screen, another tab or another app), so an answered request never shows as waiting.
export function ViewScreen({ path }: { path: string }) {
  askRow(path);   // an alert's ?on=<id>: the lists of this page begin with that row
  const focused = useIsFocused(), tab = useContext(TabShown), shown = focused && tab;
  const [again, setAgain] = useState<Record<string, string> | undefined>(undefined);
  const was = useRef(shown);
  useEffect(() => { if (shown && !was.current) setAgain({}); was.current = shown; }, [shown]);
  useEffect(() => {
    let left = 0;
    const s = AppState.addEventListener('change', (a) => { if (a === 'background') left = Date.now(); else if (a === 'active' && left && Date.now() - left > AWAY_MS) { left = 0; if (was.current) setAgain({}); } });
    return () => s.remove();
  }, []);
  // photos or a form sent behind the person have arrived: the page in front is read again
  useEffect(() => uploads.onSaved(() => { if (was.current) setAgain({}); }), []);
  const bare = path.split(/[?#]/)[0]!, page = useMemo(() => ({ path: bare, again: () => setAgain({}) }), [bare]);
  useLook(shown ? bare : '');
  const box = useRef<HostInstance>(null);
  const [top, setTop] = useState(0);
  const measure = useCallback(() => box.current?.measureInWindow((_x, y) => setTop(y || 0)), []);
  return (
    <SafeAreaView edges={SIDES} style={{ flex: 1 }}>
      <View ref={box} onLayout={measure} style={{ flex: 1 }}>
        {/* on an iPhone the kit's page makes room for the keyboard itself */}
        <KeyboardAvoidingView enabled={Platform.OS === 'android'} behavior="padding" keyboardVerticalOffset={top} style={{ flex: 1 }}>
          <PagePath.Provider value={path.split('?')[0]}><PageOf.Provider value={page}><KitViewScreen path={path} extra={again} views={pages} go={go} upload={sendForm as never} custom={blocks} /></PageOf.Provider></PagePath.Provider>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}
