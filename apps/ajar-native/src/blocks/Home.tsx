import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Pressy, useTheme } from '../ui';
import { HIT, radius, space, type } from '../theme';
import { Icon } from '../icons';

/** The search box at the top of the app's home: type and press search on the keyboard. */
export function SearchBox({ place, go }: { place?: { id: string; name: string }; go: (to: string) => void }) {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const send = () => go(`/search?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(place ? { near: place.id } : {}) })}`);
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, paddingRight: space.xs, minHeight: HIT + 10, borderRadius: 999, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        <TextInput value={q} onChangeText={setQ} onSubmitEditing={send} returnKeyType="search" placeholder="What do you need?" placeholderTextColor={c.text2} accessibilityLabel="What do you need?" autoCorrect={false} style={{ flex: 1, minWidth: 0, minHeight: HIT, fontSize: type.input, color: c.text }} />
        <Pressy onPress={send} label="Search rentals"><View style={{ width: HIT, height: HIT, borderRadius: HIT / 2, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}><Icon name="search" color={c.onInk} size={22} /></View></Pressy>
      </View>
      <Pressy role="link" label={place ? `Near ${place.name}. Change my area` : 'Choose an area'} onPress={() => go(place ? '/account/profile' : '/search')}><Text style={{ color: c.text2, fontSize: type.small }}>{place ? `Near ${place.name}. ` : 'Anywhere in the Greater Toronto Area. '}<Text style={{ color: c.ink, fontWeight: '600' }}>Change</Text></Text></Pressy>
    </View>
  );
}
