'use client';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SignOut } from '@/features/uploads/leave';
import { accountNav, currentItem, type ListerStatus } from './nav';

// The account menu. Wide screens: a quiet column beside every account page. Phones: one bar under the header with the way
// back and a button that opens the groups; the account home shows the groups in the page instead (AccountMenu).
// Under both, on a phone: the same five buttons the app has along its bottom (apps/ajar-native/src/portals.ts, member).
const TABS = [['/', 'Home', 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-6h4v6'], ['/search', 'Search', 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20'], ['/account', 'My Ajar', 'M5 8h14l-1 12H6L5 8ZM9 8V7a3 3 0 0 1 6 0v1'],
  ['/account/updates', 'Updates', 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20.5h4'], ['/account#everything', 'More', 'M4 7h16M4 12h16M4 17h16']] as const;
export function AccountNav({ status, unread }: { status: ListerStatus; unread: number }) {
  const path = usePathname() ?? '/account', groups = accountNav(status), cur = currentItem(groups, path);
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => { box.current?.removeAttribute('open'); }, [path]);
  const list = (
    <>
      {groups.map((g) => <details key={g.title + path} className="an-g" open={cur ? g.items.includes(cur) : g.title === 'Renting' || g.title === 'Lending'}><summary className="an-h">{g.title}</summary><ul>{g.items.map((x) => <li key={x.href}><Link href={x.href} prefetch={false} aria-current={cur?.href === x.href ? 'page' : undefined}>{x.label}{x.href === '/account/updates' && unread ? <span className="count">{unread}</span> : null}</Link></li>)}</ul></details>)}
      <SignOut variant="ghost sm" className="an-out" />
    </>);
  return (
    <>
      <nav className="an-side" aria-label="Account"><Link className="an-home" href="/account" aria-current={path === '/account' ? 'page' : undefined}>My account</Link>{list}</nav>
      {path === '/account' ? null : <div className="an-bar">
        <Link href="/account" className="an-back"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>My account</Link>
        <details className="an-all" ref={box} onKeyDown={(e) => { if (e.key === 'Escape') { box.current?.removeAttribute('open'); box.current?.querySelector('summary')?.focus(); } }}><summary data-testid="account-menu">{cur?.label ?? 'All pages'}</summary><nav className="an-panel" aria-label="Account pages">{list}</nav></details>
      </div>}
      <nav className="an-tabs" aria-label="Main buttons">{TABS.map(([href, label, d]) => <Link key={href} href={href} prefetch={false} aria-current={path === href ? 'page' : undefined}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg><span>{label}</span>
        {href === '/account/updates' && unread ? <span className="count" aria-label={`${unread} new`}>{unread > 99 ? '99+' : unread}</span> : null}</Link>)}</nav>
    </>
  );
}
/** The groups as rows, at the foot of the account home on a phone. */
export function AccountMenu({ status, unread }: { status: ListerStatus; unread: number }) {
  const at = useRef<HTMLElement>(null);
  useEffect(() => { if (window.location.hash === '#everything') at.current?.scrollIntoView(); }, []); // the page arrives after its skeleton, so the browser's own jump finds nothing
  return (
    <section ref={at} className="an-menu" id="everything" aria-label="Everything in your account">
      {accountNav(status).map((g) => <div key={g.title} className="an-g"><h2>{g.title}</h2><ul>{g.items.map((x) => <li key={x.href}><Link href={x.href} prefetch={false}><span><b>{x.label}</b><small>{x.hint}</small></span>{x.href === '/account/updates' && unread ? <span className="count">{unread}</span> : null}</Link></li>)}</ul></div>)}
      <SignOut variant="ghost" className="" />
    </section>
  );
}
