// The Shopify names were made singular by cutting letters, which left "Golf Sho", "Touring Cano" and "Fishing Maps & Chart".
// cleanName() repairs the words that rule breaks and keeps a list ("Maps & Charts") plural. The slug keeps its old
// spelling, so no address changes.
const WORDS = { Sho: 'Shoe', Snowsho: 'Snowshoe', Cano: 'Canoe', Backho: 'Backhoe', Stof: 'Stove', Sief: 'Sieve', Hif: 'Hive', Claf: 'Clave', Autoclaf: 'Autoclave', Buse: 'Bus', Minibuse: 'Minibus', Trolleybuse: 'Trolleybus',
  Abacuse: 'Abacus', Styluse: 'Stylus', Trellise: 'Trellis', Ax: 'Axe', Pickax: 'Pickaxe', Ty: 'Tie', Dy: 'Die', Booty: 'Bootie', Boily: 'Boilie', Taxis: 'Taxi' };
const plural = (w) => (/(s|x|ch|sh)$/i.test(w) ? (/ss$|x$|ch$|sh$|bus$/i.test(w) ? `${w}es` : w) : /[^aeiou]y$/i.test(w) ? w.replace(/y$/i, 'ies') : /elf$/i.test(w) ? w.replace(/f$/i, 'ves') : /[^o]o$/i.test(w) && /^cargo$/i.test(w) ? `${w}es` : /knife$/i.test(w) ? w.replace(/fe$/i, 'ves') : `${w}s`);
const MASS = /(ware|wear|equipment|gear|furniture|machinery|clothing|apparel|larvae|aeration|watercraft|jewelry|decoration|storage|music|resin|foam|chalk|incense|yarn|media|technology|lighting|bedding|seating|maintenance)$|^(art|craft)$/i;
export function cleanName(name) {
  const words = name.replace(/[A-Za-z]+/g, (w) => WORDS[w] ?? w).replace(/\bFly (Tying|Tie)\b/g, 'Fly Tying');
  const first = words.split(' & ')[0].split(',')[0].match(/[A-Za-z-]+$/)?.[0] ?? '';
  if (!words.includes(' & ') || !/[^s]s$/i.test(first) || /^(bus|canvas|glass|lens)$/i.test(first) || /\)$/.test(words)) return words;
  const last = words.match(/[A-Za-z]+$/)?.[0];
  return !last || /s$/i.test(last) || MASS.test(last) ? words : words.slice(0, -last.length) + plural(last);
}
