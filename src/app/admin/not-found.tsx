import Link from 'next/link';

export const metadata = { title: 'Not found' };
// A record that is gone or a mistyped address inside the portal: the menu stays, and the way back is the first page.
export default function NotFound() { return (<><h1>We could not find that</h1><p>The record may be removed, or the address is mistyped. Pick a page in the menu, or search for it by name or number.</p><p><Link className="btn btn--primary" href="/admin">Back to your first page</Link></p></>); }
