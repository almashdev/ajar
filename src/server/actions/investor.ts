'use server';
import { redirect } from 'next/navigation';
import { adminArchive, adminSaveDocument, adminSaveInvestor, adminSendLink, type AdminResult } from '@almash/kit/investor';
import { investorDeps, requireInvestorAdmin } from '@/server/investor';

// Admin > Investors: the staff id is the verified staff session's; the database checks the Admin again.
const back = (r: AdminResult): never => redirect(`/admin/investors?ok=${r.ok ? 1 : 0}&m=${encodeURIComponent(r.message)}`);
export async function investorSaveInvestor(f: FormData): Promise<void> { back(await adminSaveInvestor(investorDeps(), await requireInvestorAdmin(), f)); }
export async function investorSendLink(f: FormData): Promise<void> { back(await adminSendLink(investorDeps(), await requireInvestorAdmin(), f)); }
export async function investorSaveDocument(f: FormData): Promise<void> { back(await adminSaveDocument(investorDeps(), await requireInvestorAdmin(), f)); }
export async function investorArchive(f: FormData): Promise<void> { back(await adminArchive(investorDeps(), await requireInvestorAdmin(), f)); }
