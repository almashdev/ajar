# Design rules from the owner's 4 reels (Nov 20). Apply on every site, portal and app, in every brand.

## Reel 1 (mhmdnabdev): perceived speed
- Same load time, but one feels instant: use SKELETON screens shaped like the content, never a bare spinner. (r48-pf did this for portal routes; extend it to every async block, list, card, image and the native app.)

## Reel 2 (charles.unemployed): 10 CSS rules
1. Nested rounded corners: inner radius = outer radius − padding.
2. Borders use alpha colours, e.g. rgb(0 0 0 / 0.12), not solid hex.
3. Build palettes in OKLCH, not HSL (equal lightness looks equal).
4. Gradients: `linear-gradient(90deg in oklch, …)` so the middle doesn't go grey.
5. Icon stroke width matches the weight of the adjacent text.
6. Carousels: fade the edges with `mask: linear-gradient(90deg, transparent, black 15% 85%, transparent)`.
7. Icon swaps: blur the outgoing icon while fading (`filter: blur(4px)`).
8. Dark mode: show depth with lighter surfaces, not shadows.
9. Full-height sections use `100dvh`, not `100vh`.
10. Product shots on white: `mix-blend-mode: multiply`.

## Bonus from the same creator (mobile rules)
- inputs/selects/textareas font-size ≥ 16px (no iOS zoom)
- `-webkit-tap-highlight-color: transparent`, with its own `:active` state
- `inputmode="numeric"` on number fields
- hover styles only inside `@media (hover: hover)`
- `autocomplete="one-time-code"` on code inputs
- `overscroll-behavior: contain` on popups and sheets
- `type="email"` on email fields
- `touch-action: manipulation` on buttons
- `enterkeyhint="send"` on chat inputs
- carousels: `scroll-snap-type: x mandatory` on the track and `scroll-snap-align: start` on the cards

## Reels 3 + 4 (bendoescareer, charles.unemployed): UX and animation principles
- Exaggerated feedback on key moments (success, book, pay).
- Origin awareness: menus, sheets and popovers grow from the tapped element (transform-origin at the trigger), not from the centre.
- Staggering: list and card entrances one after another (30–50ms apart).
- Squash and stretch: a subtle press squash on buttons, a stretch on drag.
- Rubber banding: overscroll and drag past the end springs back.
- Doherty threshold: visible response in under 400ms (optimistic UI, instant pressed state).
- Anticipation: a tiny wind-up before big moves (e.g. the car drive-off pulls back slightly first).
- Fitts's law and bigger hit areas: primary actions large and near the thumb; ≥ 44×44px targets, with hit areas larger than the visuals.
- Slow in, slow out: ease-in-out everywhere, never linear (except spinners and progress).
- Hick's law and Miller's law: fewer choices per screen, ≤ 7 grouped items, progressive disclosure.
- Follow-through: details settle a beat after the main motion stops.
- Arcs: moving elements travel in slight arcs, not dead-straight lines.
- Von Restorff effect: the primary CTA is visually distinct and alone.
- Timing: UI animations under 300ms (micro-interactions 120–250ms).
- Interruptible motion: animations can be reversed or cancelled mid-way (CSS transitions or springs, not locked keyframes).
- Secondary action: a small flourish backs up the main one (e.g. a heart burst; a confetti tick on booking confirmed).
- Solid drawing / 3D: give flat surfaces depth with shading and layering.
- Staging the focus: dim or de-emphasise everything except the focus during key moments (modals, the checkout step).
- Pose to pose: key states are designed first, transitions between them second.
- Overall appeal: polish over quantity.
- Postel's law: be liberal in the input you accept (phone/date/postal formats, paste-friendly).
- Jakob's law: follow the patterns users already know (standard nav, checkout, date pickers).
- Frequency of use: the more often something is used, the LESS animation it gets (no animation on the Admin rows used daily; keep motion for rare or celebratory moments).
- Peak-end rule: make the best moment and the ending great (booking confirmed, payment done, return complete, payout sent).
- All of it respects prefers-reduced-motion and the "Pause animations" control.

## Enforcement
- Motion and colour tokens in the design kit carry these defaults (OKLCH palette, alpha borders, radius helpers, easing and duration tokens, stagger helper).
- A lint/check flags `100vh`, linear easing on UI transitions, solid hex borders in components, inputs under 16px, hover outside `(hover: hover)`, and animations over 300ms.
- This is part of definition-of-done.md (design item).

## HTTP status (no soft 404s, no meta-refresh redirects)
- A segment `loading.tsx` wraps every page below it in Suspense. Once its skeleton streams, the status is already 200, so a later `notFound()` is a soft 404 and a later `redirect()` becomes a meta refresh. Search engines index the first and ignore the second.
- Never put a `loading.tsx` above a page or layout that can call `notFound()`, `redirect()` or a helper that does (public dynamic pages: listings, products, places, blog, guides, careers; customer portal detail pages).
- Settle existence and redirects before any Suspense boundary: in the page itself (with no segment skeleton above it), in a layout above the boundary, or in the proxy. Auth gates live in the proxy (a real 307 to sign-in) and in the portal layout above the skeleton.
- Keep the fast feel with a nested `<Suspense>` inside the page around slow, secondary sections (suggestions, reviews, related items), after the existence check. Portal skeletons go in a `(skeleton)` route group that holds only pages that never 404 or redirect; Staff and Admin portals keep theirs (signed in, never indexed, gated by their layout).
- Enforced: a lint test fails when a `loading.tsx` sits above a page that can 404 or redirect, and the smoke or e2e run asserts a known-missing public URL answers a real 404 and a known redirect answers a real 307 or 308 (fetch with `redirect: 'manual'`). Never loosen those checks to accept a 200.
