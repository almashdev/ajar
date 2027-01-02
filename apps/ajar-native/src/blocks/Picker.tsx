import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { fit } from '@almash/kit/select/match';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Field, Pressy, useTheme } from '../ui';
import { HIT, radius, space, type } from '../theme';
import { Icon } from '../icons';
import { MONTHS, addMonths, dayText, longDay, monthGrid, readDay, dayOff, type Days } from '../adapt';

/** What a choice or a date looks like in a form: a box with the value, which opens a panel. */
export function PickBox({ label, value, hint, icon, onPress }: { label: string; value: string; hint: string; icon: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ color: c.text2, fontSize: type.small, fontWeight: '600' }}>{label}</Text>
      <Pressy onPress={onPress} label={`${label}: ${value || hint}`}>
        <View style={{ minHeight: HIT, flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: radius.inner, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
          <Text style={{ flex: 1, fontSize: type.input, color: value ? c.text : c.text2 }}>{value || hint}</Text>
          <Icon name={icon} color={c.text2} size={20} />
        </View>
      </Pressy>
    </View>
  );
}
/** A panel from the bottom of the screen, clear of the home bar; at most a tablet page wide. */
export function Panel({ open, onClose, title, tall, children }: { open: boolean; onClose: () => void; title: string; tall?: boolean; children: ReactNode }) {
  const { c, reduce } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    // style-allow: none when Reduce Motion is on
    <Modal visible={open} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)' }}>
        <Pressable accessibilityLabel="Close" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onPress={onClose} />
        <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 560, maxHeight: '88%', ...(tall ? { height: '80%' } : {}), backgroundColor: c.card, borderTopLeftRadius: radius.outer, borderTopRightRadius: radius.outer, padding: space.l, paddingBottom: space.l + inset.bottom, gap: space.m }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
            <Text accessibilityRole="header" style={{ flex: 1, fontSize: type.h2, fontWeight: '600', color: c.text }}>{title}</Text>
            <Pressy onPress={onClose} label="Close"><View style={{ width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" color={c.text} /></View></Pressy>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}
export type Option = { value: string; label: string };
export function ChoiceField({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (v: string) => void }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const shown = useMemo(() => fit(options, find, (o) => o.label), [find, options]);
  const long = options.length > 5, close = () => { setOpen(false); setFind(''); };
  return (
    <>
      <PickBox label={label} value={options.find((o) => o.value === value)?.label ?? ''} hint="Choose" icon="down" onPress={() => setOpen(true)} />
      <Panel open={open} onClose={close} title={label} tall={long}>
        {long ? <Field label="Find" value={find} onChangeText={setFind} autoCorrect={false} returnKeyType="search" /> : null}
        <FlatList data={shown} keyExtractor={(o) => o.value} keyboardShouldPersistTaps="handled" initialNumToRender={20} style={{ flexGrow: 0, flexShrink: 1 }}
          ListEmptyComponent={<Text style={{ color: c.text2, fontSize: type.body, paddingVertical: space.m }}>Nothing matches.</Text>}
          renderItem={({ item: o }) => (
            <Pressy label={o.label} onPress={() => { onChange(o.value); close(); }}>
              <View accessibilityState={{ selected: o.value === value }} style={{ minHeight: HIT + 4, flexDirection: 'row', alignItems: 'center', gap: space.m, borderBottomWidth: 1, borderColor: c.line }}>
                <Text style={{ flex: 1, fontSize: type.body, color: c.text, fontWeight: o.value === value ? '700' : '400' }}>{o.label || 'No name yet'}</Text>
                {o.value === value ? <Icon name="check" color={c.ink} /> : null}
              </View>
            </Pressy>)} />
      </Panel>
    </>
  );
}
const today = () => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }; };
/** `near` is the day before it in the same form: an empty last day opens at the month of the first day, not at today. */
export function DateField({ label, value, near, required, days, onChange }: { label: string; value: string; near?: string; required?: boolean; days?: Days; onChange: (v: string) => void }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const picked = readDay(value), now = today(), from = picked ?? readDay(near ?? '') ?? now;
  const [at, setAt] = useState({ y: from.y, m: from.m });
  const move = (n: number, icon: string, words: string) => <Pressy onPress={() => setAt(addMonths(at.y, at.m, n))} label={words}><View style={{ width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} color={c.ink} /></View></Pressy>;
  return (
    <>
      <PickBox label={label} value={picked ? longDay(value) : ''} hint="Choose a day" icon="calendar" onPress={() => { setAt({ y: from.y, m: from.m }); setOpen(true); }} />
      <Panel open={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {move(-1, 'back', 'Month before')}
          <Text accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: 'center', fontSize: type.h3, fontWeight: '600', color: c.text }}>{MONTHS[at.m - 1]} {at.y}</Text>
          {move(1, 'next', 'Month after')}
        </View>
        <View>
          <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row' }}>{['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((x) => <Text key={x} style={{ flex: 1, textAlign: 'center', color: c.text2, fontSize: type.small, paddingVertical: space.xs }}>{x}</Text>)}</View>
          {monthGrid(at.y, at.m).map((w, i) => (
            <View key={i} style={{ flexDirection: 'row' }}>{w.map((d, j) => {
              if (!d) return <View key={j} style={{ flex: 1 }} />;
              const day = dayText({ ...at, d }), on = day === value, isNow = day === dayText(now);
              const off = days ? dayOff(day, days, near) : null;
              if (off) return (
                <View key={j} accessible accessibilityLabel={`${MONTHS[at.m - 1]} ${d}, ${off}`} accessibilityState={{ disabled: true }} style={{ flex: 1, height: HIT, alignItems: 'center', justifyContent: 'center' }}>
                  <Text maxFontSizeMultiplier={1.4} style={{ fontSize: type.body, color: c.text2, opacity: 0.5, textDecorationLine: off === 'not open' ? 'none' : 'line-through' }}>{d}</Text>
                </View>);
              return (
                <Pressy key={j} style={{ flex: 1 }} label={`${MONTHS[at.m - 1]} ${d}${on ? ', chosen' : ''}`} onPress={() => { onChange(day); setOpen(false); }}>
                  <View style={{ height: HIT, alignItems: 'center', justifyContent: 'center', borderRadius: radius.inner, backgroundColor: on ? c.ink : 'transparent', borderWidth: isNow && !on ? 1 : 0, borderColor: c.ink }}>
                    <Text maxFontSizeMultiplier={1.4} style={{ fontSize: type.body, fontWeight: on || isNow ? '700' : '400', color: on ? c.onInk : c.text }}>{d}</Text>
                  </View>
                </Pressy>);
            })}</View>))}
        </View>
        {days && (days.booked.length || days.closed.length) ? <Text style={{ color: c.text2, fontSize: type.small }}>A crossed out day is taken or takes no pickup or return.</Text> : null}
        {value && !required ? <Button kind="quiet" title="Clear" onPress={() => { onChange(''); setOpen(false); }} /> : null}
      </Panel>
    </>
  );
}
