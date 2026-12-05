# @almash/kit/chat: AI live chat core (stage 1)

From CarmaCars `web/src/features/chat` (agent, guardrails, reply-path) and `integrations/ai/ollama.ts`, made brand-neutral.

Wire it: write a `BrandChat` (facts, allowed amounts, FAQs, tools that read your database, a `lead` hook), then
`runAgent(brand, localModel({ base: env.LLM_URL, model, schema: STEP_SCHEMA }), input)`. On a result with no `reply`,
use `handoffFor(result)` to get the staff note and hand the thread to a person.

Rules the core enforces: the reply may only repeat amounts tools or settings gave; no promises, discounts, legal advice or
blocked words; escalation words go to a person with no model call; every model failure is a hand-over with a staff note.
The model is the server's own (Ollama). No Workers AI, no Claude or Gemini API.

Database: apply `sql/chat.sql.tmpl` after platform and alerts (`app.chat_*`, staff-only notes, hand-over alerts, auto close job `app.job_chat_auto_close`, call it from the minute tick).
Routes: the visitor route calls `visitorAction(deps, body)` and the staff route `staffAction(db, staffId, body)` (server.ts).
UI: `<ChatWidget brand=... />` from `@almash/kit/chat/widget` on public pages, `<ChatInbox />` from `@almash/kit/chat/inbox` on the staff chat page, `@almash/kit/chat/chat.css` once.
Brand work left to each business: its `BrandChat` (facts, tools, FAQs, lead hook), the two routes, the page, the `chat` role alert routing, e2e at 375 and 1440.
