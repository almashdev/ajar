// How an item's name reads inside a sentence. Names arrive as "extension ladder", "Air Compressor" or "Trekking poles";
// a page says "rent an extension ladder", "an air compressor" and "trekking poles". One place, unit tested, so no page
// lowercases a name by itself ("a dslr camera") or writes "a extension ladder".

// words that keep their capital in the middle of a sentence; a word with two capitals or a digit (DSLR, DJ, 3D, C-Arm) keeps itself
const PROPER = new Set(('French Dutch English German Italian Spanish Swiss Swedish Danish Norwegian Finnish Austrian Hungarian Portuguese Japanese Chinese Korean Indian African American Australian Canadian Irish Scottish Welsh Turkish Persian Russian Hawaiian Celtic Gaelic Cuban Brazilian '
  + 'Mexican Vietnamese Thai Moroccan Christmas Halloween Easter Roman Northumbrian Highland Allen Phillips Torx Stillson Pulaski Dremel Adirondack Windsor Chesterfield Bundt Bluetooth Lego Newtonian Dobsonian Raman Frisbee Taylor Smith Olympic Bavarian Balinese Alpine Nordic Telemark Hula').split(' '));
const keeps = (w: string): boolean => /[A-Z].*[A-Z]/.test(w) || /^[A-Z]?\d/.test(w) || /^[A-Z]$/.test(w) || PROPER.has(w.replace(/['’]s$/, '')) || /^[A-Z]-/.test(w);
const low = (w: string): string => w.split('-').map((p, i) => (keeps(p) && !(i && p.length === 1) ? p : p.toLowerCase())).join('-');
/** Books and one maker's model keep their own title; everything else is a plain noun. */
export type NameKind = 'type' | 'model' | 'book';

/** The name in the middle of a sentence: "extension ladder", "DSLR camera", "French horn". */
export const mid = (name: string, kind: NameKind = 'type'): string => (kind === 'type' ? plain(name).replace(/ & /g, ' and ') : name);
function plain(name: string): string {
  return name.trim().replace(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9'’-]*/g, (w) => (keeps(w) && !w.includes('-') ? w : low(w)));
}
/** The name as a label or the start of a sentence: "Extension ladder". */
export const label = (name: string, kind: NameKind = 'type'): string => { const m = kind === 'type' ? plain(name) : name; return m.charAt(0).toUpperCase() + m.slice(1); };

const SINGULAR_S = /(ss|us|[^k]is|ics|canvas|lens|compass|gas|atlas|series|chess|news)$/i;
const NO_ARTICLE = /\b(equipment|gear|furniture|clothing|apparel|machinery|luggage|bedding|seating|scaffolding|lighting|cookware|dinnerware|drinkware|glassware|bakeware|flatware|barware|tableware|stemware|serveware|footwear|swimwear|eyewear|jewelry|software|golf|foosball|croquet|cornhole|bocce|chess|backgammon|badminton)$/i;
const head = (name: string) => name.replace(/\s*\(.*$/, '').replace(/\s+(of|for|with|in|on|from|without)\s.*$/i, '').trim();
/** Is the name already more than one thing ("trekking poles", "bookcases & shelves")? */
export const plural = (name: string): boolean => /s$/i.test(head(name)) && !SINGULAR_S.test(head(name));
const VOWEL = /^(?:[aeio]|u(?!ni|se|sb|sa|ku|til|r[aeio]|te)|hour|heir|honest)/i, SPELLED = /^(?:[AEFHILMNORSX][A-Z0-9]{0,4}s?)$/, SPOKEN = /^(?:LEGO|MIDI|LASER|RAID|NAS|SUP|RAM|LAN|MIG|SIM)$/;
/** "a" or "an" by sound: an LED light, a UV lamp, a ukulele, an hourglass. */
export function article(phrase: string): 'a' | 'an' {
  const w = phrase.trim().split(/[\s-]/)[0] ?? '';
  if (/^one$/i.test(w)) return 'a';
  if (/^8|^1[18]\b/.test(w)) return 'an';
  if (/^[A-Z0-9]+s?$/.test(w) && !SPOKEN.test(w)) return SPELLED.test(w) ? 'an' : 'a';
  return VOWEL.test(w) ? 'an' : 'a';
}
export interface Words {
  /** Label: "Extension ladder" */ name: string;
  /** In a sentence, no article: "extension ladder" */ n: string;
  /** With its article: "an extension ladder", "trekking poles", "a copy of Dune" */ a: string;
  /** "it" or "them" */ it: 'it' | 'them';
  /** "Own one?" in words: "costs" or "cost" */ costs: 'costs' | 'cost';
  many: boolean;
}
export function words(name: string, kind: NameKind = 'type'): Words {
  const n = mid(name, kind), many = kind !== 'book' && plural(n);
  const a = kind === 'book' ? `a copy of ${n}` : many || NO_ARTICLE.test(head(n)) ? n : `${article(n)} ${n}`;
  return { name: label(name, kind), n, a, it: many ? 'them' : 'it', costs: many ? 'cost' : 'costs', many };
}
