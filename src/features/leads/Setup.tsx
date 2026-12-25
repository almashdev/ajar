'use client';
import '@almash/kit/leads/leads.css';
import { LeadsSetup } from '@almash/kit/leads/capture';
import type { GateRules } from '@almash/kit/leads';
import { COOKIE_CHOICE_KEY } from '@/features/site/CookieNotice';

// Unsent forms and the phone box (almash REQ-123, kit leads). A visitor who chose "essential", or whose browser asks not to be
// tracked, keeps an unsent form to themselves.
const allowed = () => { try { return window.localStorage.getItem(COOKIE_CHOICE_KEY) !== 'essential'; } catch { return false; } };
export const Leads = ({ rules }: { rules: GateRules }) => <LeadsSetup brand="Ajar" rules={rules} allowed={allowed} />;
