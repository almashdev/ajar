// Runs the kit's v1 contract test against a running app, with actor tokens from the kit's fake hub (which must be
// the hub the app trusts: start the app with HUB_INTERNAL_URL pointing at it; tests/e2e/run.mjs does both).
//   node --experimental-strip-types --no-warnings scripts/contract.mjs http://127.0.0.1:3108 <keyId> <secret> <fakeHubJwkFile>
import { runConformance, report } from '../packages/kit/src/internal/conformance.ts';

export async function contract(base, key, actors) {
  const checks = await runConformance({ base, key, otherKey: { id: 'hub-to-other-2026a', secret: 'another-business-secret' }, actors });
  const r = report(checks);
  console.log(r.text); console.log(`\ncontract: ${r.passed} passed, ${r.failed} failed`);
  return r.failed === 0;
}
