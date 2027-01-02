'use client';
import dynamic from 'next/dynamic';
import { Form } from '@/features/forms/Form';
import { endActAs } from '@/server/actions/act-as';
import { signOut } from '@/server/actions/auth';
import type { Queue } from './queue';

// The queue on every page of a person who is signed in, and its end: no file of a person stays on the device once they sign out.
// The queue's own code loads only for them.
export const TrayMount = dynamic(() => import('./Tray'), { ssr: false });
export const forgetFiles = async (q: Queue): Promise<void> => { try { await (await import('./queue')).forget(q); } catch { /* offline: signing out goes first */ } };

export const SignOut = ({ variant, className }: { variant: string; className: string }) => <Form action={async () => { await forgetFiles('member'); return signOut(); }} submit="Sign out" variant={variant} className={className} />;
export const StopActing = ({ view = false }: { view?: boolean }) => <Form action={async () => { await forgetFiles('member'); return endActAs(); }} submit={view ? 'Stop looking' : 'Stop acting'} variant="ghost sm" className="" />;
export const StaffSignOut = () => <form method="post" action="/sso/logout" className="nav-form" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void forgetFiles('staff').finally(() => f.submit()); }}><button type="submit">Sign out</button></form>;
