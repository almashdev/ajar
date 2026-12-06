'use client';
import { useCallback, useEffect, useState } from 'react';
import { call, has, haptic, inApp, platform } from '@/lib/native/bridge';
import { pushState, registerPush, setPushTopics, testPush, unregisterPush, type PushState } from '@/server/actions/push';
import { ANDROID_CHANNEL, topicLabel } from './topics';

// Phone alerts, in the store app only (hidden in a browser): turn them on for this phone, choose the topics, send a
// test. The phone's token is registered with the signed-in person; turning alerts off removes it.
const FCM = 'FirebaseMessaging';
export function AppAlertsCard() {
  const [st, setSt] = useState<PushState | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const app = typeof window !== 'undefined' && inApp() && has(FCM);

  const load = useCallback(async (t: string | null) => { setSt(await pushState(t)); }, []);
  useEffect(() => {
    if (!app) return;
    let live = true;
    (async () => {
      let t: string | null = null;
      try { const p = (await call<{ receive: string }>(FCM, 'checkPermissions')).receive; if (p === 'granted') t = (await call<{ token?: string }>(FCM, 'getToken')).token ?? null; } catch { t = null; }
      if (live) { setToken(t); await load(t); }
    })();
    return () => { live = false; };
  }, [app, load]);
  if (!app || !st) return null;

  async function turnOn() {
    setBusy(true); setMsg('');
    try {
      const p = (await call<{ receive: string }>(FCM, 'requestPermissions')).receive;
      if (p !== 'granted') { setMsg('Alerts are off in the phone settings. Open Settings, Ajar, Notifications to allow them.'); return; }
      if (platform() === 'android') await call(FCM, 'createChannel', ANDROID_CHANNEL).catch(() => undefined);
      const t = (await call<{ token?: string }>(FCM, 'getToken')).token ?? null;
      if (!t) { setMsg('This phone could not be set up for alerts. Try again in a moment.'); return; }
      const r = await registerPush({ token: t, platform: platform() ?? 'android', device: platform() === 'ios' ? 'iPhone' : 'Android phone' });
      if (!r.ok) { setMsg(r.message ?? 'That did not work. Try again.'); return; }
      setToken(t); haptic('success'); setMsg('Alerts are on for this phone.'); await load(t);
    } catch { setMsg('That did not work. Try again.'); } finally { setBusy(false); }
  }
  async function turnOff() {
    setBusy(true); setMsg('');
    await unregisterPush({ token });
    await call(FCM, 'deleteToken').catch(() => undefined);
    setToken(null); setMsg('Alerts are off for this phone.'); await load(null); setBusy(false);
  }
  async function toggle(t: string, on: boolean) {
    const next = on ? [...new Set([...st!.topics, t])] : st!.topics.filter((x) => x !== t);
    setSt({ ...st!, topics: next, chosen: true });
    const r = await setPushTopics(next);
    if (!r.ok) setMsg(r.message ?? 'That did not save.');
  }
  return (
    <section className="card" aria-labelledby="alerts-h" data-testid="app-alerts-card">
      <h2 id="alerts-h" style={{ marginTop: 0 }}>Alerts on this phone</h2>
      {st.this_device ? (
        <>
          <ul className="plain stack">{st.all.map((t) => { const w = topicLabel(st.role, t); return (
            <li key={t}><label className="check"><input type="checkbox" role="switch" className="switch" checked={st.topics.includes(t)} onChange={(e) => void toggle(t, e.target.checked)} /> <span><strong>{w.label}</strong><br /><span className="small muted">{w.hint}</span></span></label></li>); })}</ul>
          <div className="row"><button type="button" className="btn btn--ghost btn--sm ghost sm" disabled={busy} title={busy ? 'One moment: this is still working.' : undefined} onClick={async () => { const r = await testPush(); setMsg(r.n ? 'A test alert is on its way.' : 'No phone is set up for alerts yet.'); }}>Send a test alert</button>
            <button type="button" className="btn btn--ghost btn--sm ghost sm" disabled={busy} title={busy ? 'One moment: this is still working.' : undefined} onClick={() => void turnOff()}>Turn alerts off</button></div>
        </>
      ) : <><p>Get a notice the moment someone asks to rent your item, answers your request or sends a message.</p><button type="button" className="btn btn--primary amber" disabled={busy} title={busy ? 'One moment: this is still working.' : undefined} onClick={() => void turnOn()} data-testid="app-alerts-on">Turn alerts on</button></>}
      <p className="small muted" role="status" aria-live="polite">{msg}</p>
    </section>
  );
}
