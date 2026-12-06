import { headers } from 'next/headers';
import { DOM_GUARD_SCRIPT } from '@almash/kit/src/client-error/index.ts';

// Before React runs: the page survives the browser translating it (kit 0.1.7 client-error). Carries the request's nonce.
export async function DomGuard() {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: DOM_GUARD_SCRIPT }} />;
}
