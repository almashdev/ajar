import { zip } from './zip.ts';
import { bytes, cmsSignedData, iconPng, passJson, pemToDer, signedAttrs, type PassFacts } from './pkpass.ts';

// Signs and zips one pass. The brand passes its own Pass Type ID certificate, key, Apple's WWDR certificate and ids (PEM text,
// \n as two characters is fine). Until all five are set, walletReady is false and the brand hides the button.
export interface WalletConfig { cert?: string; key?: string; wwdr?: string; passTypeId?: string; teamId?: string }
export interface PassImage { name: string; data: Uint8Array }

export function walletReady(c: WalletConfig): c is Required<WalletConfig> { return !!(c.cert && c.key && c.wwdr && c.passTypeId && c.teamId); }

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const pem = (v: string) => v.replace(/\\n/g, '\n');
const buf = (b: Uint8Array) => new Uint8Array(b);

/** The brand's own images (icon.png, icon@2x.png, logo.png ...) or, with none, plain icons in three sizes. */
export function defaultImages(): PassImage[] {
  return [{ name: 'icon.png', data: iconPng(29) }, { name: 'icon@2x.png', data: iconPng(58) }, { name: 'icon@3x.png', data: iconPng(87) }];
}

export async function buildPass(config: WalletConfig, facts: PassFacts, images: PassImage[] = defaultImages(), at = new Date()): Promise<Uint8Array> {
  if (!walletReady(config)) throw new Error('Apple Wallet is not set up');
  const files: Array<{ name: string; data: Uint8Array }> = [
    { name: 'pass.json', data: bytes(JSON.stringify(passJson(facts, { passTypeId: config.passTypeId, teamId: config.teamId }))) },
    ...images,
  ];
  const manifest: Record<string, string> = {};
  for (const x of files) manifest[x.name] = hex(await crypto.subtle.digest('SHA-1', buf(x.data)));
  const manifestBytes = bytes(JSON.stringify(manifest));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buf(manifestBytes)));
  const key = await crypto.subtle.importKey('pkcs8', buf(pemToDer(pem(config.key))), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, buf(signedAttrs(digest, at))));
  const cms = cmsSignedData({ signerCert: pemToDer(pem(config.cert)), chain: [pemToDer(pem(config.wwdr))], digest, at, signature });
  return zip([...files, { name: 'manifest.json', data: manifestBytes }, { name: 'signature', data: cms }]);
}
