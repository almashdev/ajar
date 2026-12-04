# kit calls

In-site video calls on the company's own LiveKit, behind a provider seam (reference platform release 50, 5010 and 5011).

- `token.ts` (server only): `callsConfig(env)` is **off** until `CALLS_PROVIDER=livekit`, `LIVEKIT_URL` (wss), `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` (32+ characters) are set; `fake` works only outside production. `ticketFor`, `mintToken` (HS256, 10 minutes), `verifyWebhook` (the body's sha256 in a JWT by the same key), `webhookEvent` (joined, left), `roomName(prefix, kind, id)`.
- `adapter.ts`: the media seam (`MediaSession`), `parseMsg` (slide, ask, chat of 500 characters, hand), `acceptSlide` (only the presenter moves slides), `orderPeople`, `openSession` (loads `livekit-client` with a dynamic import, so only call pages carry it).
- `fake-adapter.ts`: no media; the build's `/api/calls/fake` relay carries presence and messages (never in production).
- `CallRoom.tsx` + `calls.css`: lobby, tiles, mute, camera, screen share, raise hand, chat, the deck in sync with the presenter, an Admin's live attendance list, the outside link fallback.

A build wires: `POST /api/calls/token` (its own database decides who joins which room as what), `/api/calls/presence` (heartbeat), `/api/calls/webhook` (LiveKit, checked), `/api/calls/live` (Admin attendance), and `/api/calls/fake` outside production. One LiveKit on the Almash server serves every build: one key pair per build, rooms prefixed with the build's slug (`infra/livekit/`).

`livekit-client` is an optional peer: install it only in a build that turns calls on.
