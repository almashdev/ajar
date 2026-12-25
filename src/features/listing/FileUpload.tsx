'use client';
import { useState } from 'react';
import { Files, PHOTO_OR_PDF } from '@/features/uploads/parts';

// Add a file to a listing (a manual, a guide, a size chart), one at a time with the name renters see. The server reads the
// type from the bytes and builds the key.
export function FileUpload({ listingId, max, count }: { listingId: string; max: number; count: number }) {
  const [label, setLabel] = useState('');
  if (count >= max) return <p className="small muted">This listing holds {max} files, the most it can. Remove one to add another.</p>;
  return (
    <div className="stack">
      <label className="field"><span>File name renters see</span><input type="text" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /><small>For example: Set-up guide, Size chart.</small></label>
      <Files group={`file:${listingId}`} sender="file" args={{ listing: listingId, label }} label="The file" hint="PDF, JPEG or PNG, up to 15 MB. Renters can download it from the listing page." accept={PHOTO_OR_PDF} max={1} maxMb={15} camera={false} chooseLabel="Choose a file" testId="file" />
    </div>
  );
}
