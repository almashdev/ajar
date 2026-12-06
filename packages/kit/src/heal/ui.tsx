// Admin > Self-healing (kit heal/): what needs you (what was tried, Resolve, Save as fix), what is being fixed, what was
// fixed this week, the fix library (Switch off, Switch on) and the server's last report. Server components with plain
// forms; the business passes the status (app.heal_status) and three server actions that call app.heal_resolve,
// app.heal_save_fix and app.heal_playbook_toggle with the signed-in Admin's id. Styled by @almash/kit/learn/learn.css
// (lr-*) with the portal's colours, as the investor portal and the academy.
import type { ReactNode } from 'react';
import { crawlerVerdict, healSections, type HealIncident, type HealStatus } from './index.ts';

type Action = (f: FormData) => void | Promise<void>;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="lr-card" aria-labelledby={id}><h2 className="lr-h2" id={id}>{title}</h2>{children}</section>;
}
function Tried({ i }: { i: HealIncident }) {
  if (!i.tried.length) return <p className="lr-small lr-muted">Nothing tried yet.</p>;
  return <ul className="lr-list lr-small">{i.tried.map((t, n) => <li key={n}>{when(t.at)}: {t.playbook ?? t.action} ({t.verified ? 'cleared' : t.verified === false ? 'did not clear' : t.result})</li>)}</ul>;
}

export function SelfHealing({ status, resolve, saveFix, toggle, notice }: { status: HealStatus; resolve: Action; saveFix: Action; toggle: Action; notice?: { ok: boolean; message: string } | null }) {
  const { needs, fixing, fixed } = healSections(status);
  const c = status.counts;
  return (
    <div className="lr" data-guide="self-healing">
      <h1 className="lr-h1">Self-healing</h1>
      <p className="lr-lead">The site fixes its own problems from this library of fixes. What it cannot fix is listed first, with what was tried. Money is never fixed automatically.</p>
      {notice ? <p role={notice.ok ? 'status' : 'alert'} className={`lr-note ${notice.ok ? 'lr-good' : 'lr-bad'}`}>{notice.message}</p> : null}
      <p className="lr-small">{c.escalated} need you, {c.open} being fixed, {c.healed_7d} fixed this week ({c.healed_by_playbook_7d} by a fix), {c.attempts_7d} fixes run this week.</p>
      <Section id="heal-needs" title="Needs you">
        {needs.length === 0 ? <p className="lr-muted">Nothing. Every problem this week cleared by itself or with a fix.</p> : needs.map((i) => (
          <article key={i.id} id={`incident-${i.number}`} className="lr-row">
            <p><strong>#{i.number} {i.title}</strong>{i.money ? <span className="lr-badge"> money</span> : null}</p>
            <p className="lr-small">{i.escalation_reason}</p>
            {i.detail ? <p className="lr-small lr-muted">{i.detail}</p> : null}
            <Tried i={i} />
            <form action={resolve} className="lr-form">
              <input type="hidden" name="incident" value={i.id} />
              <label><span>What fixed it</span> <input name="note" required minLength={3} maxLength={1000} /></label>
              <button type="submit" className="lr-btn lr-ghost">Resolve</button>
            </form>
            {i.money ? null : (
              <form action={saveFix} className="lr-form">
                <input type="hidden" name="incident" value={i.id} />
                <label><span>Fix to run next time</span> <select name="action" required defaultValue="">
                  <option value="" disabled>Choose a fix</option>
                  {status.actions.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                </select></label>
                <button type="submit" className="lr-btn">Save as fix</button>
              </form>
            )}
          </article>
        ))}
      </Section>
      <Section id="heal-fixing" title="Being fixed">
        {fixing.length === 0 ? <p className="lr-muted">Nothing right now.</p> : <ul className="lr-list">{fixing.map((i) => <li key={i.id}>#{i.number} {i.title} <span className="lr-small lr-muted">({i.attempts} tried, last seen {when(i.last_seen)})</span></li>)}</ul>}
      </Section>
      <Section id="heal-fixed" title="Fixed in the last 7 days">
        {fixed.length === 0 ? <p className="lr-muted">Nothing needed fixing.</p> : <ul className="lr-list">{fixed.map((i) => <li key={i.id}>#{i.number} {i.title} <span className="lr-small lr-muted">({i.healed_by === 'playbook' ? 'by a fix' : i.healed_by === 'staff' ? `by an Admin: ${i.resolution_note ?? ''}` : 'cleared by itself'}, {when(i.healed_at)})</span></li>)}</ul>}
      </Section>
      <Section id="playbooks" title="Fix library">
        <ul className="lr-list">{status.playbooks.map((p) => (
          <li key={p.id} className="lr-row">
            <span>{p.title} <span className="lr-small lr-muted">({p.action_label}; {p.successes} fixed, {p.failures} failed{p.disabled_reason ? `; ${p.disabled_reason}` : ''})</span></span>
            <form action={toggle}>
              <input type="hidden" name="id" value={p.id} /><input type="hidden" name="enabled" value={p.enabled ? 'false' : 'true'} />
              <button type="submit" className="lr-btn lr-ghost">{p.enabled ? 'Switch off' : 'Switch on'}</button>
            </form>
          </li>
        ))}</ul>
      </Section>
      {status.crawlers ? (
        <Section id="heal-crawlers" title="Search engine crawlers (24 hours)">
          <p className="lr-small">{crawlerVerdict(status.crawlers)}</p>
          {status.crawlers.day.length ? <ul className="lr-list lr-small">{status.crawlers.day.map((d) => <li key={d.engine}>{d.engine === 'google' ? 'Googlebot' : 'Bingbot'}: {d.hits} visits, {d.avg_ms} ms on average, {d.e5xx} server errors, {d.slow} slow</li>)}</ul> : null}
          {status.crawlers.failing.length ? <ul className="lr-list lr-small">{status.crawlers.failing.map((f) => <li key={`${f.status} ${f.path}`}>{f.path}: {f.count} answers {f.status}, last {when(f.last)}</li>)}</ul> : null}
          {status.crawlers.days.length ? <p className="lr-small lr-muted">Googlebot by day: {status.crawlers.days.map((d) => `${d.day} ${d.hits} visits, ${d.e5xx} errors`).join('; ')}</p> : null}
          <p className="lr-small lr-muted">Counted at the server for crawlers verified by their address. Answers Cloudflare served from its cache do not reach the server.</p>
        </Section>
      ) : null}
      <Section id="heal-server" title="The server">
        {status.server.reported_at ? <p className="lr-small">Last report {when(status.server.reported_at)}: build {status.server.web_tag ?? 'unknown'}, {status.server.web_health ?? 'health unknown'}, disk {status.server.disk_pct ?? '?'}% used, certificate {status.server.cert_days ?? '?'} days left.</p>
          : <p className="lr-small lr-muted">The heal agent on the server has not reported yet. Server fixes wait until it does.</p>}
        <p className="lr-small lr-muted">{status.note}</p>
      </Section>
    </div>
  );
}
