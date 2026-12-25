import { useState } from 'react';
import { Platform, Share, Text, TextInput, View } from 'react-native';
import type { Run } from '@almash/kit/native-app/Blocks';
import type { Act } from '@almash/kit/native-app/view';
import { Pressy, useTheme } from '../ui';
import { HIT, radius, space, type } from '../theme';
import { Icon } from '../icons';

/** The search box at the top of a feed: type and press search on the keyboard. `to` is the feed it searches with its filters, `area` the screen that changes the town. */
export function SearchBox({ place, q: start = '', to = '/search', area = '/filters', go }: { place?: { id: string; name: string }; q?: string; to?: string; area?: string; go: (to: string) => void }) {
  const { c } = useTheme();
  const [q, setQ] = useState(start);
  const send = () => { const p = new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(place ? { place: place.id } : {}) }).toString(); go(p ? `${to}${to.includes('?') ? '&' : '?'}${p}` : to); };
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, paddingRight: space.xs, minHeight: HIT + 10, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        <TextInput value={q} onChangeText={setQ} onSubmitEditing={send} returnKeyType="search" placeholder="What do you need?" placeholderTextColor={c.text2} accessibilityLabel="What do you need?" autoCorrect={false} style={{ flex: 1, minWidth: 0, minHeight: HIT, fontSize: type.input, color: c.text }} />
        <Pressy onPress={send} label="Search rentals"><View style={{ width: HIT, height: HIT, borderRadius: HIT / 2, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}><Icon name="search" color={c.onInk} size={22} /></View></Pressy>
      </View>
      <Pressy role="link" label={place ? `Near ${place.name}. Change the area` : 'Choose an area'} onPress={() => go(area)}><Text style={{ color: c.text2, fontSize: type.small }}>{place ? `Near ${place.name}. ` : 'Near you. '}<Text style={{ color: c.ink, fontWeight: '600' }}>Change</Text></Text></Pressy>
    </View>
  );
}

export type Action = { label: string; icon: string; on?: boolean; to?: string; act?: Act; share?: string };
/** Short actions on one line, each an icon over its word: save, compare, share. `share` opens the phone's share sheet. */
export function Actions({ items, go, run }: { items: Action[]; go: (to: string) => void; run: Run }) {
  const { c } = useTheme();
  const [say, setSay] = useState('');
  const press = async (a: Action) => {
    if (a.share) return void Share.share(Platform.OS === 'ios' ? { url: a.share } : { message: a.share }).catch(() => {});
    if (a.to) return go(a.to);
    if (a.act) setSay((await run(a.act)).message ?? '');
  };
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', gap: space.s }}>
        {items.map((a) => <Pressy key={a.icon} label={a.label} onPress={() => press(a)} style={{ flex: 1 }}><View style={{ minHeight: 56, borderRadius: radius.inner, borderWidth: 1, borderColor: c.line, backgroundColor: a.on ? c.surface : c.card, alignItems: 'center', justifyContent: 'center', gap: 2, padding: space.xs }}><Icon name={a.icon} color={c.ink} size={20} /><Text maxFontSizeMultiplier={1.4} style={{ color: c.text, fontSize: type.small, fontWeight: '600' }}>{a.label}</Text></View></Pressy>)}
      </View>
      {say ? <Text accessibilityLiveRegion="polite" style={{ color: c.text2, fontSize: type.small }}>{say}</Text> : null}
    </View>
  );
}
