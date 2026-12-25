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
 *  "ajar:photo" (features/item/Gallery.tsx). After a number or a skip the photo opens by itself (`retry`). Not drawn for a member. */
export function PhotoBox({ rules }: { rules: GateRules }) {
  const { ask, box } = usePhoneBox(), free = useRef(false);
  useEffect(() => {
    const on = (e: Event) => {
      const { index, total, retry } = (e as CustomEvent<{ index: number; total: number; retry?: () => void }>).detail;
      if (free.current || !photoLocked(index, total, rules)) return;
      // answered at once: the photo opens with this press; later (a number, a skip, staff): it is asked for again
      let now = true;
      ask('photos', () => { free.current = true; if (!now) retry?.(); });
      now = false;
      if (!free.current) e.preventDefault();
    };
    window.addEventListener('ajar:photo', on);
    return () => window.removeEventListener('ajar:photo', on);
  }, [ask, rules]);
  return box;
}
