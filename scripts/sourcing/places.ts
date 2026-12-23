import { zstdDecompressSync } from 'node:zlib';
import type { AsyncBuffer, FileMetaData } from 'hyparquet';
import { pickRental, type OverturePlace, type SourceElement } from './pick.ts';

// Overture Maps places (REQ-030, platform REQ-105): free open data, a new release each month, read from its public
// bucket with no account. The files are sorted by position, so one area is about 60 MB of the 13 GB: each file's index,
// then only the parts that touch the box. Licences: CDLA Permissive 2.0, Apache 2.0 (Foursquare) and CC0; the credit
// line is on the town pages.
const BUCKET = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/';
export interface Box { west: number; south: number; east: number; north: number }
/** The Greater Toronto Area, a little wide: the database keeps only what is nearest to a GTA town. */
export const GTA_BOX: Box = { west: -80.2, south: 43.3, east: -78.4, north: 44.5 };

async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  for (let left = 2; ; left--) {
    try {
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
      if (r.ok) return r;
      throw new Error(`Overture answered ${r.status}`);
    } catch (e) { if (!left) throw e; }
  }
}
const values = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map((m) => m[1]!);

/** The newest release name, for example 2026-12-16.0. */
export async function latestRelease(): Promise<string> {
  const all = values(await (await get(`${BUCKET}?list-type=2&prefix=release/&delimiter=/`)).text(), 'Prefix').map((p) => /^release\/(\d{4}-\d{2}-\d{2}\.\d+)\/$/.exec(p)?.[1]).filter((x) => !!x) as string[];
  const last = all.sort().at(-1);
  if (!last) throw new Error('Overture lists no release');
  return last;
}
/** A release that lost over a quarter of the shops now live, or has under 100, is broken: it is not imported. */
export const looksWhole = (found: number, live: number): boolean => found >= Math.max(100, live * 0.75);
/** The row ranges whose box touches the area. */
export function rangesIn(meta: FileMetaData, box: Box): Array<[number, number]> {
  const out: Array<[number, number]> = []; let at = 0;
  for (const g of meta.row_groups) {
    const n = Number(g.num_rows);
    const stat = (name: string) => g.columns.find((c) => c.meta_data?.path_in_schema.join('.') === `bbox.${name}`)?.meta_data?.statistics;
    const [x0, x1, y0, y1] = [stat('xmin')?.min_value, stat('xmin')?.max_value, stat('ymin')?.min_value, stat('ymin')?.max_value].map(Number) as [number, number, number, number];
    if (![x0, x1, y0, y1].every(Number.isFinite)) throw new Error('the Overture files have no position index');
    if (x1 >= box.west && x0 <= box.east && y1 >= box.south && y0 <= box.north) out.push([at, at + n]);
    at += n;
  }
  return out;
}
const COLUMNS = ['id', 'confidence', 'operating_status', 'names', 'taxonomy', 'websites', 'phones', 'emails', 'addresses', 'bbox'];

/** Every rental business of one release inside the box, the doubtful ones marked not listed. */
export async function fetchOvertureRentals(release: string, box: Box = GTA_BOX): Promise<{ places: number; elements: SourceElement[] }> {
  const { parquetMetadataAsync, parquetReadObjects } = await import('hyparquet');
  const xml = await (await get(`${BUCKET}?list-type=2&prefix=release/${release}/theme=places/type=place/`)).text();
  const sizes = values(xml, 'Size').map(Number);
  const files = values(xml, 'Key').map((key, i) => ({ key, size: sizes[i]! })).filter((f) => f.key.endsWith('.parquet'));
  if (!files.length) throw new Error('Overture lists no place files');
  let places = 0; const elements: SourceElement[] = [];
  for (const f of files) {
    const file: AsyncBuffer = { byteLength: f.size, slice: async (start, end) => (await get(BUCKET + f.key.split('/').map(encodeURIComponent).join('/'), { range: `bytes=${start}-${(end ?? f.size) - 1}` })).arrayBuffer() };
    const metadata = await parquetMetadataAsync(file, { initialFetchSize: 4_000_000 });
    for (const [rowStart, rowEnd] of rangesIn(metadata, box)) {
      const rows = await parquetReadObjects({ file, metadata, columns: COLUMNS, rowStart, rowEnd, compressors: { ZSTD: (b) => zstdDecompressSync(b) } }) as Array<Omit<OverturePlace, 'lat' | 'lng'> & { bbox: { xmin: number; ymin: number } }>;
      for (const r of rows) {
        const { xmin: lng, ymin: lat } = r.bbox;
        if (lng < box.west || lng > box.east || lat < box.south || lat > box.north) continue;
        places++;
        const e = pickRental({ ...r, lat, lng });
        if (e) elements.push(e);
      }
    }
  }
  return { places, elements };
}
