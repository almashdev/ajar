'use client';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from '@/server/actions/auth';
import { Form } from '@/features/forms/Form';
import { accountNav, currentItem, type ListerStatus } from './nav';

// The account menu. Wide screens: a quiet column beside every account page. Phones: one bar under the header with the way
// back and a button that opens the groups; the account home shows the groups in the page instead (AccountMenu).
export function AccountNav({ status, unread }: { status: ListerStatus; unread: number }) {
  const path = usePathname() ?? '/account', groups = accountNav(status), cur = currentItem(groups, path);
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => { box.current?.removeAttribute('open'); }, [path]);
  const list = (
    <>
      {groups.map((g) => <details key={g.title + path} className="an-g" open={cur ? g.items.includes(cur) : g.title === 'Renting' || g.title === 'Lending'}><summary className="an-h">{g.title}</summary><ul>{g.items.map((x) => <li key={x.href}><Link href={x.href} prefetch={false} aria-current={cur?.href === x.href ? 'page' : undefined}>{x.label}{x.href === '/account/updates' && unread ? <span className="count">{unread}</span> : null}</Link></li>)}</ul></details>)}
      <Form action={signOut} submit="Sign out" variant="ghost sm" className="an-out" />
    </>);
  return (
    <>
      <nav className="an-side" aria-label="Account"><Link className="an-home" href="/account" aria-current={path === '/account' ? 'page' : undefined}>My account</Link>{list}</nav>
      {path === '/account' ? null : <div className="an-bar">
        <Link href="/account" className="an-back"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>My account</Link>
        <details className="an-all" ref={box} onKeyDown={(e) => { if (e.key === 'Escape') { box.current?.removeAttribute('open'); box.current?.querySelector('summary')?.focus(); } }}><summary data-testid="account-menu">{cur?.label ?? 'All pages'}</summary><nav className="an-panel" aria-label="Account pages">{list}</nav></details>
      </div>}
    </>
  );
}
/** The groups as rows, at the foot of the account home on a phone. */
export function AccountMenu({ status, unread }: { status: ListerStatus; unread: number }) {
  return (
    <section className="an-menu" aria-label="Everything in your account">
      {accountNav(status).map((g) => <div key={g.title} className="an-g"><h2>{g.title}</h2><ul>{g.items.map((x) => <li key={x.href}><Link href={x.href} prefetch={false}><span><b>{x.label}</b><small>{x.hint}</small></span>{x.href === '/account/updates' && unread ? <span className="count">{unread}</span> : null}</Link></li>)}</ul></div>)}
      <Form action={signOut} submit="Sign out" variant="ghost" className="" />
    </section>
  );
}
