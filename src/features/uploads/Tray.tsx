'use client';
import '@almash/kit/uploads/uploads.css';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UploadTray } from '@almash/kit/uploads/tray';
import { queueOf, type Queue } from './queue';

/** The one line that says what is still on its way, in the layouts that stay while a person moves about. */
export default function Tray({ queue, user }: { queue: Queue; user: string }) {
  const router = useRouter();
  return <UploadTray box={queueOf(queue)} user={user} onSaved={() => router.refresh()} link={(href, text, className) => <Link href={href} className={className}>{text}</Link>} />;
}
