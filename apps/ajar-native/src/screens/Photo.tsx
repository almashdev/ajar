import { useContext, useEffect, useMemo, useRef } from 'react';
import { MultiPhoto } from '@almash/kit/native-app/upload-parts';
import { useUploads } from '@almash/kit/uploads';
import type { CustomBlocks } from '@almash/kit/native-app/Blocks';
import type { AppUploads } from '@almash/kit/native-app/uploads';
import { MB, PageOf, uploads } from '../uploads';

// The `photo` block (REQ-094, REQ-112): photos of a listing, a check, a visit, a charge or an ID, many at once from the
// library or one from the camera. They go up behind the person (src/uploads.ts). `up` is the server's `Behind`
// (src/server/mobile-views/account/common.ts). The server reads the type and size from the bytes, as for the website.
type Up = { group: string; max: number; already?: number; keys?: string[]; saved?: boolean; hold?: boolean; by?: string; keep?: boolean };

/** One picker's share of a group: a check waits for the photos of all its items, and each item shows its own. */
function shareOf(by: string, value: string): AppUploads {
  const group = (g: string) => uploads.group(g).filter((j) => j.args[by] === value);
  const share: AppUploads = new Proxy(uploads, { get: (_, k) => {
    if (k === 'group') return group;
    const v: unknown = Reflect.get(uploads, k);
    return typeof v === 'function' ? v.bind(k === 'line' ? share : uploads) : v;
  } });
  return share;
}

function Photos({ label, act, params, front, up }: { label: string; act: string; params: Record<string, string>; front: boolean; up: Up }) {
  const { path, again } = useContext(PageOf), { group, by, hold } = up, value = by ? params[by] ?? '' : '';
  const box = useMemo(() => (by ? shareOf(by, value) : uploads), [by, value]);
  useUploads(uploads);
  const asked = useRef('');
  // photos that arrived leave the picker once the page shows them; the page is read again when the last one is in
  useEffect(() => {
    if (!hold) return;
    const done = box.group(group).filter((j) => j.state === 'done');
    for (const j of done) if (up.keys ? up.keys.includes(String(j.result?.key)) : up.saved) uploads.remove(j.id);
    const now = done.map((j) => j.id).join();
    if (now && now !== asked.current && !box.unsent(group)) { asked.current = now; again(); }
  });
  // the phone counts the whole group: the photos of the other pickers of it are no part of this one's most
  const others = uploads.group(group).length - box.group(group).length;
  return <MultiPhoto box={box} group={group} sender="act" args={{ ...params, path, act }} label={label} max={up.max + others} already={up.already} maxMb={MB} alone={!hold} keep={up.keep !== false} front={front}
    hint={up.keep === false ? 'Sent straight to our team and not kept on this phone.' : undefined} chooseLabel={up.max === 1 ? 'Choose a photo' : undefined} />;
}

export const photoBlocks: CustomBlocks = {
  photo: (p) => { const up = p.up as Up, params = (p.params ?? {}) as Record<string, string>; return <Photos key={`${up.group}:${up.by ? params[up.by] : ''}`} label={String(p.label)} act={String(p.act)} params={params} front={!!p.front} up={up} />; }
};
