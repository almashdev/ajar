# Setup

Environment values are named in `.env.example` (names only; real values are in the server env file and GitHub secrets).

| Value | Needed for | Without it |
|---|---|---|
| `DATABASE_URL` | everything | the app answers 503 on `/api/health` |
| `SESSION_SECRET` (32+ characters) | staff sessions, unsubscribe links | staff sign-in and unsubscribe fail closed |
| `TICK_SECRET` | the minute tick | `/api/tick` answers 503 |
| `VISITOR_SALT` | visitor keys and rate limits | a development salt is used; set it in production |
| `STORAGE_ENDPOINT` and keys, or `STORAGE_DIR` | listing photos | photos go to `./var/storage` |
| `HUB_INTERNAL_URL`, `HUB_PUBLIC_URL`, `HUB_ISSUER` | staff single sign-on | `/sso/start` answers 503 |
| `CAREERS_FEED_URL` | another host for the careers feed | the central careers site is used |
| `INTERNAL_KEY_ID`, `INTERNAL_KEY_SECRET` (and `_NEXT` pair) | the hub contract | every `/internal/v1` call is refused |
| `BIZ_TO_HUB_KEY_ID`, `BIZ_TO_HUB_KEY_SECRET` | signed calls to the hub | calls go unsigned (test hub only) |
| `AWS_*`, `SES_CONFIGURATION_SET`, `RESEND_API_KEY` | sending email | email waits in the outbox |
| `TURNSTILE_SECRET`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | public forms in production | forms refuse in production, pass elsewhere |
| `CARS_CHANNEL_KEY` | sending a member's car to CarmaCars.ca (`POST /api/channel/v1/cars`) | the member gets the link to CarmaCars.ca instead; nothing is sent |
| `FLEET_BASE`, `BOOOK_BASE` | tests only: another address for the CarmaCars.ca and Boook.ca lists | the real sites are read |
| `INDEXNOW_KEY` | telling search engines | changes are logged as "no key" |

Local database: any Postgres 16. `bash scripts/migrate.sh` creates the three roles the Supabase image has (`db/bootstrap/roles.sql`), then applies the migrations.
