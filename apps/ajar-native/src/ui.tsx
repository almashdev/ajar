import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, TextInput, useColorScheme, View, type TextInputProps } from 'react-native';
import * as Haptics from 'expo-haptics';
import { dark, HIT, light, motion, radius, space, type, type Colors } from './theme';

// The app's small design kit: every screen uses these and nothing else (no one-off styles).
const Theme = createContext<{ c: Colors; reduce: boolean }>({ c: light, reduce: false });
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const s = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => s.remove();
  }, []);
  return <Theme.Provider value={{ c: scheme === 'dark' ? dark : light, reduce }}>{children}</Theme.Provider>;
}
export const useTheme = () => useContext(Theme);
const ease = Easing.bezier(0.4, 0, 0.2, 1);

/** A button with a press squash, a busy state and a success tick (haptic on success). Hit area is at least 44 pt. */
export function Button({ title, onPress, kind = 'primary', busy = false, disabled = false }: { title: string; onPress: () => void | Promise<unknown>; kind?: 'primary' | 'quiet'; busy?: boolean; disabled?: boolean }) {
  const { c, reduce } = useTheme();
  const scale = useState(() => new Animated.Value(1))[0];
  const to = (v: number) => (reduce ? scale.setValue(1) : Animated.timing(scale, { toValue: v, duration: motion.t1, easing: ease, useNativeDriver: true }).start());
  const primary = kind === 'primary';
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled }} hitSlop={8} disabled={disabled || busy}
        onPressIn={() => to(0.97)} onPressOut={() => to(1)}
        onPress={async () => { Haptics.selectionAsync().catch(() => {}); await onPress(); }}
        style={[s.btn, { backgroundColor: primary ? c.ink : 'transparent', borderColor: primary ? c.ink : c.line, opacity: disabled ? 0.5 : 1 }]}>
        {busy ? <ActivityIndicator color={primary ? c.onInk : c.ink} /> : <Text numberOfLines={2} style={[s.btnText, { color: primary ? c.onInk : c.ink }]}>{title}</Text>}
      </Pressable>
    </Animated.View>
  );
}
export const success = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

export function Field(p: TextInputProps & { label: string }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[s.label, { color: c.text2 }]}>{p.label}</Text>
      <TextInput placeholderTextColor={c.text2} {...p} style={[s.input, { color: c.text, borderColor: c.line, backgroundColor: c.card }]} />
    </View>
  );
}
export function Screen({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return <View style={{ flex: 1, backgroundColor: c.bg, padding: space.l, gap: space.m }}>{children}</View>;
}
export function Card({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return <View style={[s.card, { backgroundColor: c.card, borderColor: c.line }]}>{children}</View>;
}
export function H1({ children }: { children: ReactNode }) { const { c } = useTheme(); return <Text accessibilityRole="header" style={{ fontSize: type.h1, fontWeight: '700', color: c.text }}>{children}</Text>; }
export function P({ children, quiet }: { children: ReactNode; quiet?: boolean }) { const { c } = useTheme(); return <Text style={{ fontSize: type.body, lineHeight: 22, color: quiet ? c.text2 : c.text }}>{children}</Text>; }
export function Note({ kind, children }: { kind: 'ok' | 'warn' | 'bad'; children: ReactNode }) { const { c } = useTheme(); return <Text accessibilityLiveRegion="polite" style={{ fontSize: type.body, color: c[kind] }}>{children}</Text>; }

/** A skeleton shaped like the content (never a bare spinner), pulsing gently unless motion is reduced. */
export function Skeleton({ rows = 3, height = 72 }: { rows?: number; height?: number }) {
  const { c, reduce } = useTheme();
  const o = useState(() => new Animated.Value(0.6))[0];
  useEffect(() => {
    if (reduce) return;
    const a = Animated.loop(Animated.sequence([Animated.timing(o, { toValue: 1, duration: 700, easing: ease, useNativeDriver: true }), Animated.timing(o, { toValue: 0.6, duration: 700, easing: ease, useNativeDriver: true })]));
    a.start(); return () => a.stop();
  }, [o, reduce]);
  return <View accessibilityLabel="Loading" style={{ gap: space.m }}>{Array.from({ length: rows }, (_, i) => <Animated.View key={i} style={{ height, borderRadius: radius.outer, backgroundColor: c.surface, opacity: o }} />)}</View>;
}
/** Staggered entrance for list rows (40 ms apart), off when motion is reduced. */
export function Enter({ index, children }: { index: number; children: ReactNode }) {
  const { reduce } = useTheme();
  const v = useState(() => new Animated.Value(reduce ? 1 : 0))[0];
  useEffect(() => { if (!reduce) Animated.timing(v, { toValue: 1, duration: motion.t2, delay: Math.min(index, 8) * motion.stagger, easing: ease, useNativeDriver: true }).start(); }, [v, index, reduce]);
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>{children}</Animated.View>;
}
export function Empty({ title, body }: { title: string; body: string }) {
  return <View style={{ paddingVertical: space.xl, gap: space.s }}><Text style={{ fontSize: type.h2, fontWeight: '600' }}>{title}</Text><P quiet>{body}</P></View>;
}

const s = StyleSheet.create({
  btn: { minHeight: HIT, borderRadius: radius.outer, borderWidth: 1, paddingHorizontal: space.l, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: type.body, fontWeight: '600', textAlign: 'center' },
  label: { fontSize: type.small, fontWeight: '600' },
  input: { minHeight: HIT, fontSize: type.input, borderWidth: 1, borderRadius: radius.inner, paddingHorizontal: space.m },
  card: { borderWidth: 1, borderRadius: radius.outer, padding: radius.pad + space.s, gap: space.s }
});
