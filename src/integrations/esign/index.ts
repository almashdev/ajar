import 'server-only';
import { esignDb as kitEsignDb, type EsignDb } from '@almash/kit/src/esign/flow.ts';
import { repo } from '@/lib/db/repo';

// Signatures through the kit (kit/esign): the sign request, the signature as evidence, the signed copy made by the
// tick. Signed copies go to the same file storage as listing photos, under documents/signed/, and are served only
// after the permission check in /account/documents.
export async function esign(): Promise<EsignDb> { return kitEsignDb(await repo()); }
export { storage as documents } from '@/integrations/storage';
