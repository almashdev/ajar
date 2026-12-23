# Native app: every website page in the app

Every website page has a native screen in `apps/ajar-native`. No web view and no link to the site. The kit checker
lists what is missing: run `node node_modules/@almash/kit/bin/native-parity-check.mjs ajar` in the repo root.

Areas: public (done), account, investor (and sp), staff, admin. Each area owns its own files, so two areas never edit
the same file.

## Add an area's pages

1. **Server**: in `src/server/mobile-views/<area>.ts` call `view({ route, auth, get, acts })` once per website route.
   - `route` is the website path (`/account/orders`, `/staff/leads/:id`).
   - `auth` is `member`, `investor`, `staff` or `admin`. The server checks it on every read and write.
   - `get` returns a view document (kit `native-app/view`). Call the same data functions the website page calls.
   - `acts` are writes. Use `run(action)` to call the website's server action. Add no new business rule here.
2. **Parity**: add the routes to `apps/ajar-native/parity/<area>.json`. The key is the path under `src/app` (the form
   the checker prints), the value is `SiteView`, another screen name, or `none: <reason>`. Then run
   `node scripts/merge-parity.mjs` in `apps/ajar-native`. Never edit `parity.json` by hand.
3. **Tabs**: list the area's tabs in `apps/ajar-native/src/portals/<area>.ts`.
4. **Own screens**: only when a view document cannot draw the page. Add the file under `src/screens/` and the route in
   `src/routes-<area>.ts`.
5. **Test**: add the views to the app block in `tests/e2e/run.mjs`.

## Rules

- Refunds, payouts and taking payments stay out of the app. Show the facts and say where to act.
- A sign-in or sign-out act makes the answer carry `session`; the app keeps or forgets the token.
- A write that has a robot check on the website needs its own rate limit in the app.
- Public content pages are read from the site's own HTML (`src/features/mobile/page-reader.ts`), so words are not
  copied. A new public page needs only a line in `src/server/mobile-views/public/routes.ts` and in `parity/public.json`.
