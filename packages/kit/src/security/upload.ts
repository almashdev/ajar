import { imageSniff, isPdf } from './file-sniff.ts';

// Upload rules in one place (spec 9, "File storage"): a size cap, the type read from the file's own bytes (never from
// its name or the type the browser claims), and a storage key built by the server.

export type UploadKind = 'image' | 'pdf' | 'image_or_pdf';
export interface UploadRule { kind: UploadKind; maxBytes: number }
export const RULES = {
  photo: { kind: 'image', maxBytes: 12 * 1024 * 1024 },
  document: { kind: 'image_or_pdf', maxBytes: 15 * 1024 * 1024 },
  artwork: { kind: 'image_or_pdf', maxBytes: 25 * 1024 * 1024 }
} as const satisfies Record<string, UploadRule>;

export type UploadResult = { ok: true; ext: 'jpg' | 'png' | 'pdf'; contentType: string } | { ok: false; message: string };

export function checkUpload(bytes: Uint8Array, rule: UploadRule): UploadResult {
  if (bytes.length === 0) return { ok: false, message: 'The file is empty.' };
  if (bytes.length > rule.maxBytes) return { ok: false, message: `The file is larger than ${Math.round(rule.maxBytes / 1024 / 1024)} MB.` };
  const { jpg, png } = imageSniff(bytes);
  const pdf = isPdf(bytes);
  if (rule.kind !== 'pdf' && jpg) return { ok: true, ext: 'jpg', contentType: 'image/jpeg' };
  if (rule.kind !== 'pdf' && png) return { ok: true, ext: 'png', contentType: 'image/png' };
  if (rule.kind !== 'image' && pdf) return { ok: true, ext: 'pdf', contentType: 'application/pdf' };
  return { ok: false, message: rule.kind === 'image' ? 'Upload a JPEG or PNG photo.' : rule.kind === 'pdf' ? 'Upload a PDF.' : 'Upload a JPEG, PNG or PDF.' };
}

/** A key built by the server: `<prefix>/<yyyy>/<mm>/<uuid>.<ext>`. Nothing from the file name or the request is in it. */
export function storageKey(prefix: string, ext: string, now = new Date()): string {
  if (!/^[a-z0-9][a-z0-9/_-]{0,80}$/.test(prefix) || prefix.includes('//') || prefix.includes('..')) throw new Error('bad storage prefix');
  return `${prefix}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`;
}
