# kit search

On-site search for every brand: one dialog (`/` or Ctrl+K), a small public list the browser ranks itself, and an optional signed-in "your records" route.

1. Build the list in the brand (`src/features/search/items.ts`): pages, portal doors, products, places, guides. Item = `{ t, s?, h, g, w? }`. Run `checkItems(items, GROUPS)` in a unit test.
2. Serve it at `/api/search/index` as `{ items }` (cache it, public, no cookies).
3. Optional: `/api/search/mine?q=` returns `{ q, groups: [{key,label,rows:[{title,sub,href}]}], signedIn, message? }` for the person's own records, as their role may see them. Return `signedIn:false` when signed out.
4. In the header: `<SiteSearch brand="..." groups={{ portals:'Sign in', pages:'Pages' }} mineUrl="/api/search/mine" navigate={router.push} />` and import `@almash/kit/search/search.css` once.
5. A page with its own search field adds `data-shortcut="/"`; an Admin page that keeps Ctrl+K adds `data-testid="admin-jump"`.

Imports: `@almash/kit/search` (rank, checkItems, types), `@almash/kit/search/widget` (SiteSearch), `@almash/kit/search/search.css`.
