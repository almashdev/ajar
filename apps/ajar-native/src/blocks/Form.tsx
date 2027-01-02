import { useContext, useState } from 'react';
import { Switch, Text, View, type TextInputProps } from 'react-native';
import type { Block, Field as F } from '@almash/kit/native-app/view';
import type { Run } from '@almash/kit/native-app/Blocks';
import { Button, Field, Note, useTheme } from '../ui';
import { HIT, space, type } from '../theme';
import { PagePath, sent, typed } from '../leads';
import { useUploads } from '@almash/kit/uploads';
import { PageOf, uploads } from '../uploads';
import { Done } from '@almash/kit/native-app/Done';
import { FormVoice } from '@almash/kit/native-app/Speak';
import { ChoiceField, DateField } from './Picker';
import type { Days } from '../adapt';

type FormBlock = Extract<Block, { t: 'form' }>;
const first = (f: F): string | boolean => (f.kind === 'switch' ? !!f.value : ('value' in f && f.value) || '');
/** The right keyboard, and the phone's own password and code suggestions. */
const KEYS: Partial<Record<F['kind'], TextInputProps>> = {
  email: { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, autoComplete: 'email', textContentType: 'emailAddress' },
  password: { secureTextEntry: true, autoCapitalize: 'none', autoCorrect: false },
  code: { keyboardType: 'number-pad', autoComplete: 'one-time-code', textContentType: 'oneTimeCode' },
  number: { keyboardType: 'decimal-pad' } // a phone set to French types a comma there: the box turns it into the point our prices use
};
/** A field that belongs to one choice (`only` in src/server/mobile-views/account/common.ts). */
type When = { when?: { on: string; values: string[] } };
/** "Messages: email", "Messages: text": switches that share a first part get it once, as a heading. */
const part = (f: F) => { const i = f.kind === 'switch' ? f.label.indexOf(': ') : -1; return i > 0 ? f.label.slice(0, i) : null; };
/** A form that needs photos (`waits` in the same file): all in, it is sent as before; some on their way, the queue sends it once
 *  they are in and the person goes on. The server refuses it without its photos either way. */
type Wait = { group: string; label: string; href: string; go?: string; keep?: boolean; needs: Array<{ of?: string; have: number; min: number; words: string }> };
/** A form of the site as a phone form: long choices open a list with search, dates open a calendar. */
export function Form({ b, run, busy, go }: { b: FormBlock & { capture?: string; started?: boolean; wait?: Wait }; run: Run; busy: boolean; go: (to: string) => void }) {
  const { c } = useTheme(), path = useContext(PagePath), page = useContext(PageOf), w = b.wait;
  useUploads(uploads);
  const held = !!w && uploads.finishes.some((f) => f.group === w.group && f.state !== 'refused');
  const [v, setV] = useState<Record<string, string | boolean>>(() => Object.fromEntries(b.fields.map((f) => [f.id, first(f)])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // a contact left here and not sent becomes a lead (src/leads.ts); a form without contact fields says only that it was started
  const keep = () => { if (b.capture) typed(b.capture, v, path, !!b.started); };
  const set = (id: string) => (x: string | boolean) => { setV((cur) => ({ ...cur, [id]: x })); if (b.started) keep(); };
  const shown = b.fields.filter((f) => { const w = (f as When).when; return !w || w.values.includes(String(v[w.on] ?? '')); });
  const missing = shown.filter((f) => 'required' in f && f.required && !String(v[f.id] ?? '').trim()).map((f) => f.label)
    .concat((w?.needs ?? []).filter((n) => n.have + uploads.group(w!.group).filter((j) => n.of === undefined || (j.args.item ?? j.args.side) === n.of).length < n.min).map((n) => n.words));
  const send = async () => {
    if (w && uploads.unsent(w.group)) {
      const ok = uploads.finishWhenSent({ group: w.group, kind: 'act', args: { path: page.path, act: b.submit.act, body: { ...b.submit.params, ...v } }, label: w.label, href: w.href, keep: w.keep !== false });
      if (!ok) return setMsg({ ok: false, text: 'Sign in again, then send this.' });
      setMsg(null);
      if (w.go) go(w.go);
      return;
    }
    const r = await run(b.submit, v);
    if (r.ok && w) uploads.clear(w.group);
    // a message or a password that went out is not sent twice; everything else typed stays
    if (r.ok) setV((cur) => ({ ...cur, ...Object.fromEntries(b.fields.filter((f) => ['long', 'password', 'code'].includes(f.kind) && !first(f)).map((f) => [f.id, ''])) }));
    if (r.ok && b.capture) sent(b.capture);
    setMsg(r.message ? { ok: r.ok, text: r.message } : null);
  };
  const one = (f: F, i: number, all: F[]) => {
    const value = String(v[f.id] ?? '');
    if (f.kind === 'switch') {
      const head = part(f), grouped = !!head && [all[i - 1], all[i + 1]].some((x) => x && part(x) === head);
      const say = grouped ? f.label.slice(head.length + 2) : f.label;
      return (
        <View key={f.id}>
          {grouped && !(all[i - 1] && part(all[i - 1]!) === head) ? <Text accessibilityRole="header" style={{ color: c.text, fontSize: type.body, fontWeight: '700', marginTop: space.s }}>{head}</Text> : null}
          <View style={{ minHeight: HIT, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
            <Text style={{ flex: 1, color: grouped ? c.text2 : c.text, fontSize: type.body }}>{grouped ? say.charAt(0).toUpperCase() + say.slice(1) : say}</Text>
            {/* style-allow: a switch's knob is white in both themes, as the phone draws it */}
            <Switch style={{ alignSelf: 'center' }} value={!!v[f.id]} onValueChange={set(f.id)} accessibilityLabel={f.label} trackColor={{ true: c.ok, false: c.surface }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)} />
          </View>
        </View>);
    }
    if (f.kind === 'date') return <DateField key={f.id} label={f.label} value={value} near={String(v[all.slice(0, i).findLast((x) => x.kind === 'date')?.id ?? ''] ?? '')} required={f.required} days={(f as { days?: Days }).days} onChange={set(f.id)} />;
    if (f.kind === 'select') return f.options.length > 4 ? <ChoiceField key={f.id} label={f.label} value={value} options={f.options} onChange={set(f.id)} /> : (
      <View key={f.id} style={{ gap: space.xs }}>
        <Text style={{ color: c.text2, fontSize: type.small, fontWeight: '600' }}>{f.label}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>{f.options.map((o) => <View key={o.value} style={{ maxWidth: '100%' }}><Button kind={value === o.value ? 'primary' : 'quiet'} title={o.label || 'No name yet'} onPress={() => set(f.id)(o.value)} /></View>)}</View>
      </View>);
    if (f.kind === 'file') return null; // a form with a file is drawn by the kit (src/adapt.ts)
    const long = f.kind === 'long';
    return (
      <View key={f.id} style={{ gap: space.xs }}>
        <Field label={f.label} value={value} onChangeText={f.kind === 'number' ? (x) => set(f.id)(x.replace(',', '.')) : set(f.id)} onBlur={keep} multiline={long} numberOfLines={long ? 4 : 1} {...(long ? { textAlignVertical: 'top' as const } : {})} {...KEYS[f.kind]} />
        {f.hint ? <Text style={{ color: c.text2, fontSize: type.small }}>{f.hint}</Text> : null}
      </View>);
  };
  return (
    <View style={{ gap: space.m }}>
      <FormVoice fields={shown} values={v} onFill={(got) => setV((cur) => ({ ...cur, ...got }))} />
      {shown.map(one)}
      {missing.length ? <Text style={{ color: c.text2, fontSize: type.small }}>Still needed: {missing.join(', ')}</Text> : null}
      {held ? <Note kind="ok">{w!.keep === false ? 'We are sending it. Keep the app open until it is in.' : 'This is saved when the last photo is in. You can carry on.'}</Note>
        : w && !missing.length && uploads.unsent(w.group) ? <Text style={{ color: c.text2, fontSize: type.small }}>You can press the button while the photos are still being sent.</Text> : null}
      <Button title={b.submit.label} onPress={send} busy={busy} disabled={missing.length > 0} />
      {msg ? msg.ok ? <Done key={msg.text} tap={false}>{msg.text}</Done> : <Note kind="bad">{msg.text}</Note> : null}
    </View>
  );
}
