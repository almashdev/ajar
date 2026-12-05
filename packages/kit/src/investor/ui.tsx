// The investor portal's screens (kit investor/): sign-in, dashboard, documents, updates, and Admin > Investors.
// Server components with plain forms (no browser script), styled by @almash/kit/learn/learn.css (lr-*) and
// @almash/kit/investor/investor.css (iv-*), with colours from the portal's tokens. The business passes its
// name, the feed (investorFeed) and, for Admin, the server actions.
import type { ReactNode } from 'react';
import type { FeedItem } from './feed.ts';
import { fileSize, itemHref, longDate, shownKinds, versionLine, type InvestorAdmin, type InvestorMe, type Library } from './library.ts';

type Action = (f: FormData) => void | Promise<void>;

export function InvestorFrame({ business, me, base = '/investor', current, children }: { business: string; me: InvestorMe; base?: string; current: 'home' | 'documents' | 'updates'; children: ReactNode }) {
  const nav: Array<[typeof current, string, string]> = [['home', 'Dashboard', base], ['documents', 'Documents', `${base}/documents`], ['updates', 'Updates', `${base}/updates`]];
  return (
    <div className="iv">
      <header className="iv-head">
        <p className="iv-brand"><strong>{business}</strong> <span className="lr-muted">investor portal</span></p>
        <nav className="lr-tabs iv-nav" aria-label="Investor portal">
          {nav.map(([k, label, href]) => <a key={k} href={href} aria-current={k === current ? 'page' : undefined}>{label}{k === 'updates' && me.unread > 0 ? <span className="lr-badge iv-count" aria-label={`${me.unread} new`}>{me.unread}</span> : null}</a>)}
        </nav>
        <form method="post" action={`${base}/sign-out`} className="iv-out"><button type="submit" className="iv-btn-2">Sign out</button></form>
      </header>
      <main className="lr iv-main" id="main">{children}</main>
    </div>
  );
}

export function InvestorSignIn({ business, base = '/investor', sent, error, out }: { business: string; base?: string; sent?: boolean; error?: string | null; out?: boolean }) {
  return (
    <main className="lr iv-sign" id="main">
      <h1 className="lr-h1">{business} investor portal</h1>
      {sent ? <p role="status" className="lr-note lr-good">If that address belongs to an investor, a sign-in link is on its way. It works once, for 30 minutes.</p> : null}
      {out ? <p role="status" className="lr-note">You are signed out.</p> : null}
      {error === 'link' ? <p role="alert" className="lr-note lr-bad">That sign-in link was used or has expired. Ask for a new one below.</p> : null}
      {error === 'email' ? <p role="alert" className="lr-note lr-bad">Enter the email address your invitation went to.</p> : null}
      <form method="post" action={`${base}/send-link`} className="lr-card iv-form">
        <label className="iv-field"><span>Email address</span><input type="email" name="email" required autoComplete="email" inputMode="email" maxLength={254} /></label>
        <button type="submit" className="lr-btn">Email me a sign-in link</button>
        <p className="lr-small lr-muted">No password: each sign-in is a one-time link sent to the address on your invitation.</p>
      </form>
    </main>
  );
}

function DocRows({ library, base, limit }: { library: Library; base: string; limit?: number }) {
  const kinds = shownKinds(library);
  if (!kinds.length) return <p className="lr-muted">The documents are being prepared. Each one is emailed to you as it is added.</p>;
  let left = limit ?? Infinity;
  return (
    <div className="iv-docs" data-guide="investor-library">
      {kinds.map((k) => {
        if (left <= 0) return null;
        const items = k.items.slice(0, left);
        left -= items.length;
        return (
          <section key={k.key} className="iv-kind" aria-labelledby={`iv-k-${k.key}`}>
            <h3 className="lr-h3" id={`iv-k-${k.key}`}>{k.label}</h3>
            <ul className="lr-list">
              {items.map((i) => (
                <li key={i.id} className="lr-row">
                  <span className="iv-doc"><span className="iv-doc-title">{i.title}</span><span className="lr-small lr-muted">{versionLine(i)}{i.size_bytes ? `, ${fileSize(i.size_bytes)}` : ''}</span></span>
                  <a className="lr-btn iv-open" href={itemHref(base, i)} rel="noreferrer" target={i.file_kind === 'link' ? '_blank' : undefined}>{i.file_kind === 'link' ? 'Open deck' : 'Open PDF'}</a>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function WhatsNewFeed({ business, feed, compact = false, base = '/investor' }: { business: string; feed: FeedItem[]; compact?: boolean; base?: string }) {
  if (!feed.length) return <section className="lr-card"><h2 className="lr-h2">What&apos;s new at {business}</h2><p className="lr-muted">The first release notes appear here as they are written.</p></section>;
  return (
    <section className="lr-card" aria-labelledby="iv-wn-h" data-guide="investor-whats-new">
      <h2 className="lr-h2" id="iv-wn-h">What&apos;s new at {business}</h2>
      {!compact ? <p className="lr-small lr-muted">What each release of the {business} platform added, in plain words, newest first.</p> : null}
      <ol className="iv-wn">
        {feed.map((f) => (
          <li key={f.id}>
            <p className="lr-small"><strong>{f.title}</strong> <span className="lr-muted">{f.date ? longDate(f.date) : 'built, going live soon'}</span></p>
            <ul className="lr-small">{f.points.slice(0, compact ? 3 : undefined).map((p) => <li key={p}>{p}</li>)}</ul>
          </li>
        ))}
      </ol>
      {compact ? <p className="lr-small"><a href={`${base}/updates`}>Every update</a></p> : null}
    </section>
  );
}

export function InvestorDashboard({ business, me, library, feed, base = '/investor' }: { business: string; me: InvestorMe; library: Library; feed: FeedItem[]; base?: string }) {
  return (
    <>
      <h1 className="lr-h1">Hello {me.name.split(/\s+/)[0]}</h1>
      <p className="lr-lead">Your {business} documents and what each release added.</p>
      <div className="iv-grid">
        <section className="lr-card"><h2 className="lr-h2">Latest documents</h2><DocRows library={library} base={base} limit={4} /><p className="lr-small"><a href={`${base}/documents`}>Every document</a></p></section>
        <WhatsNewFeed business={business} feed={feed.slice(0, 3)} compact base={base} />
      </div>
    </>
  );
}

export function InvestorDocuments({ library, base = '/investor' }: { library: Library; base?: string }) {
  return (
    <>
      <h1 className="lr-h1">Documents</h1>
      <p className="lr-lead">The business plan, the financial forecast, the pitch deck and the feature decks, at their latest version. A PDF opens through a private link that works for 5 minutes.</p>
      <DocRows library={library} base={base} />
    </>
  );
}

export function InvestorUpdates({ business, me, feed, base = '/investor' }: { business: string; me: InvestorMe; feed: FeedItem[]; base?: string }) {
  return (
    <>
      <h1 className="lr-h1">Updates</h1>
      {me.notices.length ? (
        <section className="lr-card"><h2 className="lr-h2">Document notices</h2>
          <ul className="lr-list">{me.notices.map((n) => <li key={`${n.item}-${n.version}`} className="lr-row"><span>{n.read ? null : <span className="lr-badge lr-passed">New</span>} {n.title}, version {n.version} <span className="lr-small lr-muted">{longDate(n.at)}</span></span><a href={`${base}/documents/${n.item}`}>Open</a></li>)}</ul>
        </section>
      ) : null}
      <WhatsNewFeed business={business} feed={feed} base={base} />
    </>
  );
}

// ------------------------------------------------------------------ Admin > Investors
export function AdminInvestors({ data, actions, notice, versionBase }: {
  data: InvestorAdmin; notice?: { ok: boolean; message: string } | null; versionBase: string;
  actions: { saveInvestor: Action; sendLink: Action; saveDocument: Action; archive: Action };
}) {
  const kinds = shownKinds(data.library, true);
  return (
    <div className="lr iv-admin">
      <h1 className="lr-h1">Investors</h1>
      {notice ? <p role={notice.ok ? 'status' : 'alert'} className={`lr-note ${notice.ok ? 'lr-good' : 'lr-bad'}`}>{notice.message}</p> : null}
      <section className="lr-card" aria-labelledby="iv-a-docs">
        <h2 className="lr-h2" id="iv-a-docs">Documents</h2>
        <p className="lr-small lr-muted">A replacement is a new version: every earlier one stays here. Every active investor is emailed once per version.</p>
        {kinds.map((k) => (
          <section key={k.key} className="iv-kind"><h3 className="lr-h3">{k.label}</h3>
            {k.items.length ? null : <p className="lr-small lr-muted">Nothing in this section yet.</p>}
            <ul className="lr-list">
              {k.items.map((i) => (
                <li key={i.id} className="iv-a-item">
                  <div className="lr-row"><span className="iv-doc"><span className="iv-doc-title">{i.title} {i.archived ? <span className="lr-badge">Hidden</span> : null}</span><span className="lr-small lr-muted">{versionLine(i)}</span></span>
                    <form action={actions.archive}><input type="hidden" name="item" value={i.id} /><input type="hidden" name="archived" value={i.archived ? 'false' : 'true'} /><button type="submit" className="iv-btn-2">{i.archived ? 'Show to investors' : 'Hide from investors'}</button></form>
                  </div>
                  <details className="iv-details"><summary>Replace or see versions</summary>
                    <form action={actions.saveDocument} className="iv-form" encType="multipart/form-data">
                      <input type="hidden" name="item" value={i.id} />
                      <label className="iv-field"><span>New PDF (under 20 MB)</span><input type="file" name="file" accept="application/pdf" /></label>
                      <label className="iv-field"><span>Or a link to the deck (https)</span><input type="url" name="link_url" placeholder="https://" maxLength={500} /></label>
                      <label className="iv-field"><span>What changed (optional)</span><input type="text" name="note" maxLength={500} /></label>
                      <button type="submit" className="lr-btn">Add version {i.version + 1}</button>
                    </form>
                    <ol className="lr-small iv-history">{(i.history ?? []).map((h) => <li key={h.id}>Version {h.version}, {longDate(h.created_at)}{h.uploaded_by ? `, ${h.uploaded_by}` : ''}{h.note ? `: ${h.note}` : ''} <a href={`${versionBase}/${h.id}`}>Open</a></li>)}</ol>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <details className="iv-details" open={kinds.every((k) => !k.items.length)}><summary>Add a document</summary>
          <form action={actions.saveDocument} className="iv-form" encType="multipart/form-data">
            <label className="iv-field"><span>Section</span><select name="kind" required defaultValue={kinds[0]?.key}>{kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}<option value="_new">A new section</option></select></label>
            <label className="iv-field"><span>New section name (only for a new section)</span><input type="text" name="kind_label" maxLength={60} /></label>
            <label className="iv-field"><span>Title</span><input type="text" name="title" required minLength={3} maxLength={120} /></label>
            <label className="iv-field"><span>PDF (under 20 MB)</span><input type="file" name="file" accept="application/pdf" /></label>
            <label className="iv-field"><span>Or a link to the deck (https)</span><input type="url" name="link_url" placeholder="https://" maxLength={500} /></label>
            <button type="submit" className="lr-btn">Add the document</button>
          </form>
        </details>
      </section>
      <section className="lr-card" aria-labelledby="iv-a-people">
        <h2 className="lr-h2" id="iv-a-people">People</h2>
        <p className="lr-small lr-muted">An investor signs in with a one-time link emailed to them. Pausing or ending an investor signs them out at once.</p>
        <ul className="lr-list">
          {data.investors.map((v) => (
            <li key={v.id} className="lr-row iv-person">
              <span className="iv-doc"><span className="iv-doc-title">{v.name} <span className="lr-badge">{v.status}</span></span><span className="lr-small lr-muted">{v.email}{v.last_seen_at ? `, last seen ${longDate(v.last_seen_at)}` : ', not signed in yet'}</span></span>
              <span className="iv-actions">
                {v.status === 'active' ? <form action={actions.sendLink}><input type="hidden" name="id" value={v.id} /><input type="hidden" name="name" value={v.name} /><button type="submit" className="iv-btn-2">Send sign-in link</button></form> : null}
                <form action={actions.saveInvestor}><input type="hidden" name="id" value={v.id} /><input type="hidden" name="status" value={v.status === 'active' ? 'paused' : 'active'} /><button type="submit" className="iv-btn-2">{v.status === 'active' ? 'Pause' : 'Let in again'}</button></form>
              </span>
            </li>
          ))}
        </ul>
        <form action={actions.saveInvestor} className="iv-form">
          <h3 className="lr-h3">Add an investor</h3>
          <label className="iv-field"><span>Name</span><input type="text" name="name" required minLength={2} maxLength={120} autoComplete="off" /></label>
          <label className="iv-field"><span>Email</span><input type="email" name="email" required maxLength={254} autoComplete="off" /></label>
          <label className="iv-field"><span>Note (optional, staff only)</span><input type="text" name="note" maxLength={500} /></label>
          <button type="submit" className="lr-btn">Add and send the portal link</button>
        </form>
      </section>
    </div>
  );
}
