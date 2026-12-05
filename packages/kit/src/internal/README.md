# @almash/kit/internal
The internal API v1 the hub calls (spec 7): HMAC-SHA256 request signing (`x-almash-*` headers, 300s skew, fail closed, two key ids during rotation), actor JWT, 600/min limit, envelope `{data,next_cursor,as_of}`, `x-almash-schema` and `x-almash-contract: v1` headers.
Wire up:
- `createHandler` with the business's read models (health, metrics, leads, orders, and the rest of spec 7).
- Env: key id and secret pairs (current and next), the hub's actor public key.
- Run `npx almash-contract-test <base-url>` in CI (see ci/ci.yml); it must pass with zero failures.
