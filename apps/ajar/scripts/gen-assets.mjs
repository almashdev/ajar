// The store app's icon, splash and store graphics, drawn from the brand kit (public/brand/ajar-mark.svg: the jar with
// the amber lid and clean geometric lowercase a on ink green). Rendered with sharp (already installed for the site), so no browser is needed.
//
//   node apps/ajar/scripts/gen-assets.mjs      (from the repository root) writes assets/ (the inputs of
//                                              `npx capacitor-assets generate`) and the Play Store graphics
//
// Outputs: assets/icon-only.png (1024, iOS), assets/icon-foreground.png and icon-background.png (1024, Android adaptive),
// assets/splash.png and splash-dark.png (2732), assets/notification/drawable-*/ic_stat_ajar.png (Android status bar,
// white on transparent), store/android/play-icon-512.png and store/android/feature-graphic.png (1024 x 500).
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const APP = new URL('../', import.meta.url);
const ROOT = new URL('../../../', import.meta.url);
const sharp = createRequire(new URL('package.json', ROOT))('sharp');
const INK = '#12322B', PAPER = '#FBF6EC', AMBER = '#E8A33D';
// the mark's drawing without its rounded square (a 64 by 64 box)
const JAR = readFileSync(new URL('public/brand/ajar-mark.svg', ROOT), 'utf8').replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<rect[^>]*\/>/, '');
// the letters of the wordmark (public/brand/ajar-type.svg) in paper colour, for the feature graphic
const TYPE = readFileSync(new URL('public/brand/ajar-type.svg', ROOT), 'utf8').replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replaceAll(INK, PAPER);
// one square: the jar inside `pad` percent of margin on each side
const square = (size, pad, { bg = INK, mono = false } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  ${bg ? `<rect width="100" height="100" fill="${bg}"/>` : ''}
  <g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 64})">${mono ? JAR.replaceAll(PAPER, '#FFFFFF').replaceAll(AMBER, '#FFFFFF') : JAR}</g></svg>`;
const feature = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <rect width="1024" height="500" fill="${INK}"/>
  <g transform="translate(120 130) scale(3.75)">${JAR}</g>
  <g transform="translate(400 85) scale(5.2) translate(-76 -21)">${TYPE}</g>
  <text x="404" y="318" font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="34" fill="${AMBER}">Rent anything from people nearby</text></svg>`;

const out = [
  ['assets/icon-only.png', square(1024, 6), true],
  ['assets/icon-foreground.png', square(1024, 20, { bg: null }), false],
  ['assets/icon-background.png', `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="${INK}"/></svg>`, true],
  ['assets/splash.png', square(2732, 38), true],
  ['assets/splash-dark.png', square(2732, 38), true],
  ...[['mdpi', 24], ['hdpi', 36], ['xhdpi', 48], ['xxhdpi', 72], ['xxxhdpi', 96]].map(([d, px]) => [`assets/notification/drawable-${d}/ic_stat_ajar.png`, square(px, 2, { bg: null, mono: true }), false]),
  ['store/android/play-icon-512.png', square(512, 6), true],
  ['store/android/feature-graphic.png', feature, true]
];
for (const [file, svg, opaque] of out) {
  mkdirSync(new URL(file.replace(/[^/]+$/, ''), APP), { recursive: true });
  const w = Number(/width="(\d+)"/.exec(svg)[1]), h = Number(/height="(\d+)"/.exec(svg)[1]);
  let img = sharp(Buffer.from(svg), { density: 72, limitInputPixels: false }).resize(w, h);
  // Apple refuses an icon with an alpha channel: opaque files are flattened
  img = opaque ? img.flatten({ background: INK }).removeAlpha() : img;
  await img.png({ compressionLevel: 9, palette: opaque }).toFile(new URL(file, APP).pathname);
}
console.log('wrote', out.map((o) => o[0]).join(', '));
