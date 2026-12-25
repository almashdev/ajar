# The sign-in service's public routes are closed (REQ-112)

- `infra/site.caddy`: the api address passed every `/auth/v1` route to the sign-in service, so anyone could make accounts or try passwords there. This app keeps its own accounts and never uses that service. Only `GET /auth/v1/health` stays open, for the DNS switch's check; every other route answers 404.
- Applied by this app's next deploy, which installs the site file.
- Test: `tests/lint/auth-routes.test.mjs` fails when the service is passed on whole again, or when code starts to use it.
- Server settings: nothing changes. This site has no `AUTH_URL`: members sign in against its own database (`DATABASE_URL`, links from `APP_URL`), staff through the hub (`HUB_INTERNAL_URL`, `HUB_PUBLIC_URL`). The second test above fails when that stops being true.
