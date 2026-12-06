// The store app's native features, through the kit's one bridge (@almash/kit/native/bridge, REQ-078). Client only.
import { authenticate as kitAuthenticate } from '@almash/kit/native/bridge';
export * from '@almash/kit/native/bridge';

/** Face ID or the fingerprint; the Android prompt is titled with this brand's name. */
export const authenticate = (reason: string): Promise<boolean> => kitAuthenticate(reason, 'Unlock Ajar');
