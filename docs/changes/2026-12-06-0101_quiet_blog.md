# 0101 quiet blog (REQ-085)

Table `app.note_post` and the gateway names `note_list`, `note_get`, `note_save` (service role only, on the allow-list: 292 names). The Ajar
site serves them at `/notes` with the kit blog module (`@almash/kit/blog`, kit 0.13.4); a store's own address answers 404. Five hand-written
starting posts (`src/features/notes/seeds.ts`); the notes job on the tick adds new seeds and, when the server's own model is configured
(`LLM_URL`), writes one post every three days after the kit's lint. No menu item; one small footer link under Legal; posts are in the core
sitemap file. Links go only to CleanGuys and BuyBack Program; never PiggyBank.
