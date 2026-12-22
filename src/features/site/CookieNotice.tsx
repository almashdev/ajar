"use client"

import "@almash/kit/ui/cookie-bar.css"
import { CookieBar } from "@almash/kit/ui/cookie-bar"

// The cookie notice is the kit's one compact bar (REQ-096, REQ-112). This site sets no advertising or third-party cookies; the
// choice stays in this browser. "All" lets Lens record clicks and scrolling on public pages; "essential" records nothing.
export const COOKIE_CHOICE_KEY = "ajar-cookie-choice"
const read = () => { try { return window.localStorage.getItem(COOKIE_CHOICE_KEY) } catch { return "storage is off: no notice, nothing is stored" } }
export function CookieNotice() {
  return <CookieBar text="We use what is needed to run the site and our own visit counts. No advertising cookies."
    decided={() => read() !== null}
    onChoice={(c) => { try { window.localStorage.setItem(COOKIE_CHOICE_KEY, c === "all" ? "all" : "essential") } catch { /* fine */ } window.dispatchEvent(new Event("almash:consent")) }}
    privacyHref="/privacy" />
}
