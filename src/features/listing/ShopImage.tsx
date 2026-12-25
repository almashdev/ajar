'use client';
import { Files } from '@/features/uploads/parts';

// The shop's logo or banner: one JPEG or PNG, checked by the server from its bytes. A logo is sent as it is.
export function ShopImage({ kind }: { kind: 'logo' | 'banner' }) {
  const logo = kind === 'logo';
  return <Files group={`shop-${kind}`} sender={kind} label={logo ? 'Change the logo' : 'Change the banner'} hint={logo ? 'A square JPEG or PNG works best.' : 'A wide JPEG or PNG, about four times as wide as it is tall.'}
    accept={logo ? 'image/jpeg,image/png' : 'image/*'} shrink={!logo} max={1} maxMb={logo ? 5 : 12} camera={false} chooseLabel="Choose a picture" testId={`shop-${kind}`} />;
}
