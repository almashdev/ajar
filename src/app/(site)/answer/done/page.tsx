import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';

export const metadata = privateMeta('Answer sent');
export default function Done() {
  return <AuthShell title="Your answer is sent"><p className="note ok" role="status">Thank you. The renter has been told by email.</p><p><Link className="btn btn--primary" href="/account">Open my account</Link></p></AuthShell>;
}
