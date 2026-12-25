'use client';
import { useEffect, useRef } from 'react';
import '@almash/kit/leads/leads.css';
import { LeadsSetup } from '@almash/kit/leads/capture';
import { usePhoneBox } from '@almash/kit/leads/gate';
import { photoLocked, type GateRules } from '@almash/kit/leads';
import { COOKIE_CHOICE_KEY } from '@/features/site/CookieNotice';

// Unsent forms and the phone box (almash REQ-123, kit leads). A visitor who chose "essential", or whose browser asks not to be
// tracked, keeps an unsent form to themselves.
const allowed = () => { try { return window.localStorage.getItem(COOKIE_CHOICE_KEY) !== 'essential'; } catch { return false; } };
export const Leads = ({ rules }: { rules: GateRules }) => <LeadsSetup brand="Ajar" rules={rules} allowed={allowed} />;
/** The box for a gallery that asks the window first: before photo `index` of `total` opens it sends the cancelable event
 *  "ajar:photo" (features/item/Gallery.tsx). The photo opens on the next press after a number or a skip. Not drawn for a member. */
export function PhotoBox({ rules }: { rules: GateRules }) {
  const { ask, box } = usePhoneBox(), free = useRef(false);
  useEffect(() => {
    const on = (e: Event) => {
      const { index, total } = (e as CustomEvent<{ index: number; total: number }>).detail;
      if (free.current || !photoLocked(index, total, rules)) return;
      ask('photos', () => { free.current = true; });
      if (!free.current) e.preventDefault();
    };
    window.addEventListener('ajar:photo', on);
    return () => window.removeEventListener('ajar:photo', on);
  }, [ask, rules]);
  return box;
}
