// A small QR code encoder for item labels (YP-21): byte mode, error correction level M, versions 1 to 6 (up to 106
// bytes, enough for a label link). Follows ISO/IEC 18004: Reed-Solomon over GF(256), the function patterns, the mask
// with the lowest penalty and the format bits. Returns the module grid (true is dark).
const DATA_CODEWORDS = [0, 16, 28, 44, 64, 86, 108];
const EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4];
const ALIGN = [0, 0, 18, 22, 26, 30, 34];
const at = (a: readonly number[], i: number): number => a[i] ?? 0;

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function rsDivisor(degree: number): number[] {
  const r = new Array<number>(degree).fill(0); r[degree - 1] = 1; let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = gfMul(at(r, j), root); if (j + 1 < r.length) r[j] = at(r, j) ^ at(r, j + 1); }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data: number[], divisor: number[]): number[] {
  const r = new Array<number>(divisor.length).fill(0);
  for (const b of data) { const f = b ^ (r.shift() as number); r.push(0); divisor.forEach((c, i) => { r[i] = at(r, i) ^ gfMul(c, f); }); }
  return r;
}

export function qrMatrix(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const version = [1, 2, 3, 4, 5, 6].find((v) => bytes.length + 2 <= at(DATA_CODEWORDS, v));
  if (!version) throw new Error('The text is too long for a label code.');
  const size = version * 4 + 17;
  // data bits: mode, count, bytes, terminator, padding
  const bits: number[] = [];
  const put = (val: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8));
  const cap = at(DATA_CODEWORDS, version) * 8;
  put(0, Math.min(4, cap - bits.length)); while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // blocks (all the same size for these versions), error correction, interleaving
  const nb = at(BLOCKS, version), per = at(DATA_CODEWORDS, version) / nb, ec = at(EC_PER_BLOCK, version), div = rsDivisor(ec);
  const blocks = Array.from({ length: nb }, (_, i) => data.slice(i * per, (i + 1) * per));
  const ecs = blocks.map((b) => rsRemainder(b, div));
  const all: number[] = [];
  for (let i = 0; i < per; i++) blocks.forEach((b) => all.push(at(b, i)));
  for (let i = 0; i < ec; i++) ecs.forEach((e) => all.push(at(e, i)));

  const g = new Array<boolean>(size * size).fill(false), fnm = new Array<boolean>(size * size).fill(false);
  const get = (x: number, y: number) => g[y * size + x] === true, isFn = (x: number, y: number) => fnm[y * size + x] === true;
  const put1 = (x: number, y: number, dark: boolean) => { g[y * size + x] = dark; };
  const set = (x: number, y: number, dark: boolean) => { put1(x, y, dark); fnm[y * size + x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  }
  if (at(ALIGN, version)) { const a = at(ALIGN, version); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(a + dx, a + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
  const format = (mask: number) => {
    const d = (0 << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412; const bit = (i: number) => ((b >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  // the codewords, in the zigzag
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!isFn(x, y) && k < all.length * 8) { put1(x, y, ((at(all, k >>> 3) >>> (7 - (k & 7))) & 1) !== 0); k++; }
    }
  }
  const MASKS: ReadonlyArray<(x: number, y: number) => boolean> = [(x, y) => (x + y) % 2 === 0, (_x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const apply = (mask: number) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!isFn(x, y) && MASKS[mask]?.(x, y)) put1(x, y, !get(x, y)); };
  const penalty = () => {
    let p = 0, dark = 0;
    for (let a = 0; a < size; a++) {
      let rr = 1, rc = 1;
      for (let b = 1; b < size; b++) {
        if (get(b, a) === get(b - 1, a)) { rr++; if (rr === 5) p += 3; else if (rr > 5) p++; } else rr = 1;
        if (get(a, b) === get(a, b - 1)) { rc++; if (rc === 5) p += 3; else if (rc > 5) p++; } else rc = 1;
      }
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) if (get(x, y) === get(x + 1, y) && get(x, y) === get(x, y + 1) && get(x, y) === get(x + 1, y + 1)) p += 3;
    for (const c of g) if (c) dark++;
    return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  };
  let best = 0, bestP = Infinity;
  for (let mask = 0; mask < 8; mask++) { apply(mask); format(mask); const p = penalty(); if (p < bestP) { bestP = p; best = mask; } apply(mask); }
  apply(best); format(best);
  return Array.from({ length: size }, (_, y) => g.slice(y * size, (y + 1) * size));
}
/** The code as an SVG path (one unit per module, a quiet zone of 4). */
export function qrSvg(text: string): string {
  const m = qrMatrix(text); const n = m.length + 8; let d = '';
  m.forEach((row, y) => row.forEach((c, x) => { if (c) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
