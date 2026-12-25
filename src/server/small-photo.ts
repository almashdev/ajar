// A small copy of a listing photo for the phone's widget (REQ-120): 256 px, well under the 30 KB a widget may hold. The last
// ones are kept and one is made at a time, so asking again and again costs nothing. A file that is no picture gives null.
const KEEP = 200;
const made = new Map<string, Promise<Buffer | null>>();
let turn: Promise<unknown> = Promise.resolve();

async function make(body: Uint8Array): Promise<Buffer | null> {
  try {
    const { default: sharp } = await import('sharp');
    return await sharp(body, { limitInputPixels: 50_000_000 }).rotate().resize({ width: 256, height: 256, fit: 'cover' }).flatten({ background: '#fff' }).jpeg({ quality: 68, mozjpeg: true }).toBuffer();
  } catch { return null; }
}
export function smallPhoto(key: string, body: Uint8Array): Promise<Buffer | null> {
  const had = made.get(key);
  if (had) return had;
  const p = turn.then(() => make(body));
  turn = p; made.set(key, p);
  if (made.size > KEEP) made.delete(made.keys().next().value!);
  return p;
}
