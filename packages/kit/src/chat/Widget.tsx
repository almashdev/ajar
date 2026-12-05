'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

// Live chat, the visitor's side (from CarmaCars features/live/ChatWidget.tsx, brand-neutral): a button in the corner, a
// panel with the conversation, "Talk to a person", and a way to leave a phone or email. POSTs to `endpoint` (the
// business route that calls visitorAction in ./server.ts); the conversation's secret lives in this browser only.
// Import '@almash/kit/chat/chat.css' once. `brand` is the name in the header; `placeholder` is the input hint.
type Msg = { id: number; sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; staff?: string | null };
type Poll = { ok: boolean; error?: string; number?: string; status?: string; staff_typing?: boolean; has_contact?: boolean; agent?: string | null; token?: string; messages?: Msg[] };

const vidKey = (k: string) => `${k}_vid`;
const store = (k: string) => ({
  get: () => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (v: string | null) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } }
});
const vid = (k: string) => {
  const s = store(vidKey(k)); let v = s.get();
  if (!v) { v = crypto.randomUUID(); s.set(v); }
  return v;
};

export function ChatWidget({ brand, endpoint = '/api/chat', storageKey = 'ak_chat', page, item, placeholder = 'Write a message' }: {
  brand: string; endpoint?: string; storageKey?: string; page?: string; item?: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [status, setStatus] = useState('ai');
  const [agent, setAgent] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [hasContact, setHasContact] = useState(false);
  const [text, setText] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unread, setUnread] = useState(0);
  const last = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; if (open) setUnread(0); }, [open]);

  const post = useCallback(async (body: Record<string, unknown>): Promise<Poll> => {
    const r = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    return (await r.json()) as Poll;
  }, [endpoint]);

  const merge = useCallback((p: Poll) => {
    if (!p.ok) { if (p.error === 'not_found') { store(storageKey).set(null); setToken(null); setMsgs([]); last.current = 0; } return; }
    if (p.status) setStatus(p.status);
    setAgent(p.agent ?? null); setTyping(Boolean(p.staff_typing)); if (p.has_contact !== undefined) setHasContact(p.has_contact);
    const fresh = (p.messages ?? []).filter((m) => m.id > last.current);
    if (!fresh.length) return;
    last.current = Math.max(...fresh.map((m) => m.id));
    setMsgs((cur) => [...cur.filter((m) => m.id > 0), ...fresh]);
    if (!openRef.current) setUnread((n) => n + fresh.filter((m) => m.sender !== 'visitor').length);
  }, [storageKey]);

  // resume a conversation kept in this browser
  useEffect(() => { const t = store(storageKey).get(); if (t && /^[0-9a-f]{64}$/.test(t)) setToken(t); }, [storageKey]);
  // read new messages every few seconds while a conversation exists
  useEffect(() => {
    if (!token) return;
    let stop = false;
    const tick = async () => { try { const p = await post({ action: 'poll', token, after: last.current }); if (!stop) merge(p); } catch { /* try again next time */ } };
    void tick();
    const t = setInterval(tick, open ? 3000 : 15000);
    return () => { stop = true; clearInterval(t); };
  }, [token, open, post, merge]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [msgs.length, typing]);

  const ensure = async (): Promise<string | null> => {
    if (token) return token;
    const p = await post({ action: 'open', vid: vid(storageKey), page: page ?? location.pathname, item, greet: true });
    if (!p.ok || !p.token) { setError('Chat is not available right now. Please try again in a moment.'); return null; }
    store(storageKey).set(p.token); setToken(p.token); merge(p);
    return p.token;
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true); setError('');
    const tok = await ensure();
    if (!tok) { setBusy(false); return; }
    setMsgs((c) => [...c, { id: -Date.now(), sender: 'visitor', body: t }]);
    setText('');
    try { merge(await post({ action: 'send', token: tok, text: t, after: last.current })); }
    catch { setError('Your message did not send. Please try again.'); setText(t); }
    setBusy(false);
  };
  const person = async () => { const tok = await ensure(); if (tok) merge(await post({ action: 'person', token: tok, after: last.current })); };
  const leave = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = contact.trim(); if (!v || !token) return;
    const p = await post(v.includes('@') ? { action: 'contact', token, email: v } : { action: 'contact', token, phone: v });
    if (p.ok) { setHasContact(true); setContact(''); } else setError('That did not look like a phone number or an email.');
  };

  return (
    <div className="akch" data-open={open ? 'true' : 'false'}>
      {open && (
        <section className="akch-panel" role="dialog" aria-label={`Chat with ${brand}`}>
          <header className="akch-head">
            <strong>{agent ? `${agent} from ${brand}` : brand}</strong>
            <button type="button" className="akch-x" aria-label="Close chat" onClick={() => setOpen(false)}>×</button>
          </header>
          <div className="akch-log" ref={log} role="log" aria-live="polite" aria-label="Messages" tabIndex={0}>
            {msgs.filter((m) => m.sender !== 'system').map((m) => (
              <p key={m.id} className={`akch-msg akch-msg--${m.sender === 'visitor' ? 'me' : 'them'}`}>{m.body}</p>
            ))}
            {typing && <p className="akch-msg akch-msg--them akch-typing" aria-label="Typing">…</p>}
            {status === 'waiting' && <p className="akch-note">A team member will join soon.</p>}
            {status === 'closed' && <p className="akch-note">This chat is closed. Write a message to start again.</p>}
          </div>
          {!hasContact && token && msgs.length > 1 && (
            <form className="akch-contact" onSubmit={leave}>
              <label htmlFor="akch-contact">Phone or email, in case we get cut off</label>
              <div><input id="akch-contact" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="email" /><button type="submit">Save</button></div>
            </form>
          )}
          {error && <p className="akch-error" role="alert">{error}</p>}
          <form className="akch-form" onSubmit={send}>
            <textarea value={text} rows={2} maxLength={2000} placeholder={placeholder} aria-label="Your message"
              onChange={(e) => { setText(e.target.value); if (token) void post({ action: 'typing', token }).catch(() => undefined); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
            <div className="akch-actions">
              {status === 'ai' && <button type="button" className="akch-link" onClick={person}>Talk to a person</button>}
              <button type="submit" disabled={busy || !text.trim()}>Send</button>
            </div>
          </form>
        </section>
      )}
      <button type="button" className="akch-launch" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? 'Close' : 'Chat'}{!open && unread > 0 && <span className="akch-badge">{unread}</span>}
      </button>
    </div>
  );
}
