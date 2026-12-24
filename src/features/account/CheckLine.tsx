'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { DataCheck } from './now';

// The account's open checks on an inner page: one line to the list on the account home. Never on the home itself (the
// list is there) nor for a check this page fixes.
export function CheckLine({ checks }: { checks: DataCheck[] }) {
  const path = usePathname() ?? '';
  const open = checks.filter((c) => !path.startsWith(c.fix_url));
  if (path === '/account' || !open.length) return null;
  const one = open[0]!, need = open.some((c) => c.level === 'block');
  return (
    <p className={`check-line${need ? ' need' : ''}`} role="status" data-testid="data-checks">
      {open.length === 1 ? <Link href={one.fix_url}>{one.title}</Link> : <Link href="/account#to-fix">{open.length} things to finish on your account</Link>}
      {need ? <span className="badge bad">Needed</span> : null}
    </p>
  );
}
