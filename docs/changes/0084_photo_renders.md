# 0084: listing photo renders (renders, gate, retries)

Ported from the reference platform release 48 AN (3150) and release 50 (3700) through the kit: `sql/photo-render.sql.tmpl` and `photos/` (vendored).

- **Queue**: every listing photo (`app.listing_photo`, status ready) is queued on upload and on a new file; deleting the photo deletes its row. Photos already on file are queued by the migration.
- **Renders**: the minute tick (`photo_renders`, `src/server/jobs/tick.ts`) claims at most 4 a minute, under the daily cap (`app.photo_render_setting.daily`, 200), and only when an image model key is set (`GEMINI_API_KEY`, optional `GEMINI_IMAGE_MODEL`; `src/integrations/renders`). With no key nothing is claimed and nothing is spent.
- **Gate**: a render is kept only when it is a real image, at least 600 px on its short side and close to the photo's shape; else it is tried again. Three tries at most (a timed-out claim counts), then it is **flagged** with the reason.
- **The real photo stays until a render passes**: `/media/<photo key>` serves the render once it passed (`app.api_media_access` now gives `serve_key`), so no page changes; while a render waits the real photo is cached 10 minutes only, so the render shows soon after it passes.
- **Staff**: Listings > **Photo renders** (`/staff/listings/renders`, Admin and Trust and Safety): counts, the flagged ones with the reason, **Make again** (resets the tries) and **Use the real photo**.

Tests: `db/tests/99_photo_renders.sql`, `src/integrations/renders/renders.test.ts`.
