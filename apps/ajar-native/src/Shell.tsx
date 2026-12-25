import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLayout } from '@almash/kit/native-app/Layout';
import { ScreenGuard } from '@almash/kit/native-app/problem';
import { Icon } from './icons';
import { onTab, setTabs, takeTab } from './nav';
import { portalsFor } from './portals';
import { Pressy, useTheme } from './ui';
import { HIT, space, type } from './theme';
import { TabShown, ViewScreen } from './ViewScreen';

// The app's frame: the portals of this person and the tabs of the open one, along the bottom on a phone and down the side
// on a tablet or an open fold. A tab keeps its place and what was typed while another is open. `people` changes with each
// sign-in, so nobody sees a page read for the person before.
export function Shell({ roles, unread, people }: { roles: string[]; unread: number; people: number }) {
  const { c } = useTheme(), { cls } = useLayout();
  const side = cls !== 'compact';
  const portals = useMemo(() => portalsFor(roles), [roles]);
  const [pid, setPid] = useState(portals[0]!.id);
  const [open, setOpen] = useState<Record<string, string>>({});
  const portal = portals.find((p) => p.id === pid) ?? portals[0]!;
  const path = open[portal.id] ?? portal.tabs[0]!.path;
  const here = `${people}:${portal.id}:${portal.tabs.some((t) => t.path === path) ? path : portal.tabs[0]!.path}`;
  const [seen, setSeen] = useState<string[]>([]);
  if (!seen.includes(here)) setSeen([...seen.filter((k) => k.startsWith(`${people}:`)), here]);

  const jump = useCallback(() => {
    const to = takeTab();
    const p = to && (portals.find((x) => x.id === pid && x.tabs.some((t) => t.path === to)) ?? portals.find((x) => x.tabs.some((t) => t.path === to)));
    if (p) { setPid(p.id); setOpen((o) => ({ ...o, [p.id]: to! })); }
  }, [portals, pid]);
  useEffect(() => { setTabs(portals.flatMap((p) => p.tabs.map((t) => t.path))); queueMicrotask(jump); return onTab(jump); }, [portals, jump]);

  const tabs = portal.tabs.map((t) => {
    const on = here.endsWith(`:${t.path}`), n = t.path === '/account/updates' ? unread : 0;
    return (
      <Pressy key={t.path} role="tab" label={n ? `${t.label}, ${n} new` : t.label} onPress={() => setOpen({ ...open, [portal.id]: t.path })} style={side ? { width: '100%' } : { flex: 1 }}>
        <View accessibilityState={{ selected: on }} style={{ minHeight: HIT + 8, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: side ? space.m : 0 }}>
          <View>
            <Icon name={t.icon} color={on ? c.ink : c.text2} width={on ? 2.3 : 1.7} />
            {n ? <View style={{ position: 'absolute', top: -4, left: 14, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: c.bad, alignItems: 'center', justifyContent: 'center' }}><Text maxFontSizeMultiplier={1} style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>{n > 99 ? '99' : n}</Text></View> : null}
          </View>
          <Text maxFontSizeMultiplier={1.2} style={{ color: on ? c.ink : c.text2, fontSize: 12, fontWeight: on ? '700' : '500' }}>{t.label}</Text>
        </View>
      </Pressy>);
  });
  const inset = useSafeAreaInsets();
  const bar = <View accessibilityRole="tablist" style={side ? { width: 92, paddingTop: space.l, borderRightWidth: 1, borderColor: c.line, backgroundColor: c.card } : { flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingBottom: inset.bottom }}>{tabs}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: portals.length > 1 || side ? c.card : c.bg }} edges={{ top: 'additive', left: side ? 'additive' : 'off', right: 'off', bottom: 'off' }}>
      {portals.length > 1 ? (
        <View style={{ flexDirection: 'row', gap: space.xs, padding: space.s, backgroundColor: c.card }}>
          {portals.map((p) => {
            const on = p.id === portal.id;
            return <Pressy key={p.id} role="tab" label={p.label} onPress={() => setPid(p.id)} style={side ? {} : { flex: 1 }}><View style={{ minHeight: HIT, paddingHorizontal: space.l, borderRadius: HIT / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.ink : 'transparent' }}><Text maxFontSizeMultiplier={1.3} style={{ color: on ? c.onInk : c.text2, fontSize: type.small, fontWeight: '700' }}>{p.label}</Text></View></Pressy>;
          })}
        </View>) : null}
      <View style={{ flex: 1, flexDirection: side ? 'row' : 'column-reverse' }}>
        {bar}
        <View style={{ flex: 1, backgroundColor: c.bg }}>
          {seen.filter((k) => k.startsWith(`${people}:`)).map((k) => {
            const on = k === here;
            return <View key={k} style={{ flex: 1, display: on ? 'flex' : 'none' }}><TabShown.Provider value={on}><ScreenGuard><ViewScreen path={k.split(':').slice(2).join(':')} /></ScreenGuard></TabShown.Provider></View>;
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}
