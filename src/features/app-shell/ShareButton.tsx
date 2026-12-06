'use client';
import { ShareButton as KitShareButton } from '@almash/kit/native/ShareButton';

// Share a page through the phone's share sheet, in the store app only: the kit's one button (REQ-078).
export function ShareButton({ title, path, className = 'btn ghost sm' }: { title: string; path: string; className?: string }) {
  return <KitShareButton title={title} path={path} text={`${title} on Ajar`} className={className} />;
}
