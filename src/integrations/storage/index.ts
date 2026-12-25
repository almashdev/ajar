import 'server-only';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { s3Store, safeKey, MemoryStore, type Store } from '@almash/kit/src/storage/s3.ts';
import { env, isProd } from '@/lib/env';

// File storage (adapter rule: one interface, a real one and a fake). On the server this is the storage service next
// to the database (S3-compatible, STORAGE_ENDPOINT); without it, files go to a folder on disk (local runs, and a host
// with a mounted volume); STORAGE=memory is the fake for tests, never used on the live site. Files are only ever served by the app after a
// permission check (/media), never from a public bucket.
function diskStore(root: string): Store {
  const at = (k: string) => { const p = resolve(root, safeKey(k)); if (!p.startsWith(resolve(root) + '/')) throw new Error('bad key'); return p; };
  return {
    async put(key, body, contentType) { const p = at(key); await mkdir(dirname(p), { recursive: true }); await writeFile(p, body); await writeFile(`${p}.type`, contentType); },
    async get(key) { try { const p = at(key); return { body: new Uint8Array(await readFile(p)), contentType: (await readFile(`${p}.type`, 'utf8').catch(() => 'application/octet-stream')).trim() }; } catch { return null; } },
    async delete(key) { const p = at(key); await rm(p, { force: true }); await rm(`${p}.type`, { force: true }); }
  };
}
let store: Store | null = null;
export function storage(): Store {
  if (store) return store;
  if (env('STORAGE') === 'memory' && !isProd()) return (store = new MemoryStore());
  const endpoint = env('STORAGE_ENDPOINT');
  if (endpoint) return (store = s3Store({ endpoint, bucket: env('STORAGE_BUCKET') ?? 'ajar', accessKeyId: env('STORAGE_ACCESS_KEY_ID') ?? '', secretAccessKey: env('STORAGE_SECRET_ACCESS_KEY') ?? '', region: env('STORAGE_REGION') }));
  return (store = diskStore(env('STORAGE_DIR') ?? join(process.cwd(), 'var', 'storage')));
}
