// The phone's files, for the walk: kept in memory, and a transfer is a plain request.
const texts = new Map();
const files = new Map();
export const documentDirectory = 'file:///walk/';
export const FileSystemSessionType = { BACKGROUND: 0, FOREGROUND: 1 };
export const FileSystemUploadType = { BINARY_CONTENT: 0, MULTIPART: 1 };
const blobOf = async (uri) => files.get(uri) ?? (/^(blob|data):/.test(uri) ? (await fetch(uri)).blob() : null);
export const makeDirectoryAsync = async () => undefined;
export const readDirectoryAsync = async (dir) => [...texts.keys(), ...files.keys()].filter((x) => x.startsWith(dir)).map((x) => x.slice(dir.length));
export const readAsStringAsync = async (uri) => { if (!texts.has(uri)) throw new Error('no file'); return texts.get(uri); };
export const writeAsStringAsync = async (uri, text) => { texts.set(uri, text); };
export const copyAsync = async ({ from, to }) => { files.set(to, await blobOf(from)); };
export const deleteAsync = async (uri) => { for (const m of [texts, files]) for (const k of [...m.keys()]) if (k === uri || (uri.endsWith('/') && k.startsWith(uri))) m.delete(k); };
export const getInfoAsync = async (uri) => { const b = await blobOf(uri); return b ? { exists: true, size: b.size } : { exists: false }; };
export function createUploadTask(url, uri, o) {
  const stop = new AbortController();
  return { cancelAsync: async () => stop.abort(), uploadAsync: async () => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o.parameters ?? {})) f.append(k, v);
    f.append(o.fieldName, await blobOf(uri), 'photo.jpg');
    const r = await fetch(url, { method: 'POST', headers: o.headers, body: f, signal: stop.signal });
    return { status: r.status, body: await r.text() };
  } };
}
