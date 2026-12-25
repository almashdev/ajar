// REQ-070 / REQ-043: the kit's place facts (holidays, by-laws, climate normals, census) turned into short cards, each shown only
// where it changes what a renter or a lister does: the next long weekends for camping and party gear, the city's own by-law page
// before a loud tool, the cold months for snow gear, how many homes are apartments for someone who lists. A card with no data for
// the place is not made. The kit holds links to by-law pages, not their hours, so no hour is ever stated here.
import { makeCtx, rowOf, type Source } from '@almash/kit/src/place-data/index.ts';
import { ontarioHolidays } from '@almash/kit/src/place-data/holidays.ts';
import type { VizSection } from '@almash/kit/src/seo-viz/types.ts';

export interface CardPlace { slug: string; name: string; kind?: string }
export interface CardCtx { side: 'rent' | 'own'; category?: string; seasons?: readonly string[]; now?: Date }
export interface PlaceCards { sections: VizSection[]; sources: Source[] }

const WEEKEND = new Set(['party-events', 'outdoor-camping', 'boats-watercraft', 'stays', 'games-toys', 'sports', 'adventure-sports', 'vehicles-trailers', 'kitchen-appliances', 'furniture-decor']);
const NOISY = new Set(['tools', 'home-garden', 'equipment-hire', 'party-events', 'music-gear']);
const WEATHER = new Set(['outdoor-camping', 'boats-watercraft', 'sports', 'adventure-sports', 'home-garden', 'party-events']);
const BULKY = new Set(['tools', 'home-garden', 'equipment-hire', 'outdoor-camping', 'boats-watercraft', 'sports', 'adventure-sports', 'party-events', 'furniture-decor', 'vehicles-trailers', 'baby-kids', 'fitness-wellness']);
const LAW: Source = { name: 'Ontario Employment Standards Act, 2000, public holidays', url: 'https://www.ontario.ca/document/your-guide-employment-standards-act-0/public-holidays' };
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 86_400_000;
const short = (d: Date) => `${MON[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCDate()}`;

/** The next weekends made longer by an Ontario public holiday on a Friday or a Monday, first to last day. */
export function longWeekends(now: Date, count = 3): Array<{ name: string; from: Date; to: Date }> {
  const y = now.getUTCFullYear();
  return [...ontarioHolidays(y), ...ontarioHolidays(y + 1)].filter((h) => [1, 5].includes(h.date.getUTCDay())).map((h) => (h.date.getUTCDay() === 1
    ? { name: h.name, from: new Date(h.date.getTime() - 2 * DAY), to: h.date } : { name: h.name, from: h.date, to: new Date(h.date.getTime() + 2 * DAY) })).filter((w) => w.to.getTime() >= now.getTime()).slice(0, count);
}
/** Months as words: [11, 0, 1, 2] reads "December to March". Null when they are not one run round the year. */
export function monthRun(months: readonly number[]): string | null {
  if (!months.length || months.length === 12) return null;
  const has = new Set(months), first = months.filter((m) => !has.has((m + 11) % 12));
  if (first.length !== 1) return null;
  const last = (first[0]! + months.length - 1) % 12;
  return months.length === 1 ? MON[first[0]!]! : `${MON[first[0]!]} to ${MON[last]}`;
}

export function placeCards(p: CardPlace, x: CardCtx): PlaceCards {
  // a neighbourhood without its own row uses its city's: the slug is country-province-city-neighbourhood
  const own = (id: string) => {
    const seg = p.slug.split('-');
    for (let i = seg.length; i >= (p.kind === 'neighbourhood' ? 3 : seg.length); i--) {
      const r = rowOf(makeCtx({ slug: seg.slice(0, i).join('-'), name: p.name, lat: null, lng: null, kind: 'city' }), id);
      if (r) return { ...r, city: i < seg.length };
    }
    return null;
  };
  const sections: VizSection[] = [], sources: Source[] = [], rent = x.side === 'rent', fits = (s: Set<string>) => !x.category || s.has(x.category);
  const add = (s: VizSection, from: Source) => { sections.push(s); if (!sources.some((y) => y.name === from.name)) sources.push(from); };
  const seasons = x.seasons ?? [], winter = seasons.includes('winter'), summer = seasons.includes('summer');

  if (p.slug.startsWith('canada-ontario-') && fits(WEEKEND)) {
    const w = longWeekends(x.now ?? new Date());
    if (w.length) add({ id: 'long-weekends', heading: 'Next long weekends', icon: 'calendar',
      paras: [rent ? 'One item can only be in one place at a time. Send your request for these dates as soon as you know them.' : 'Open these dates in your calendar early, and allow a pickup the evening before.'],
      timeline: w.map((k) => ({ when: `${short(k.from)} to ${short(k.to)}, ${k.to.getUTCFullYear()}`, title: k.name })) }, LAW);
  }
  if (fits(NOISY)) {
    const r = own('bylaws');
    if (r && typeof r.row.url === 'string') add({ id: 'noise', heading: 'Check the noise hours first', icon: 'shield',
      paras: [`${r.city ? 'The city sets' : `${p.name} sets`} its own hours for power tools and loud music. ${rent ? 'Read them before you pick your days.' : 'Put the hours in your rules, so a renter plans around them.'}`],
      links: [{ href: r.row.url, label: r.city ? 'The city’s official by-laws' : `Official ${p.name} by-laws` }] }, r.source);
  }
  if (fits(WEATHER)) {
    const r = own('climate'), t = r?.row.tempC;
    if (r && Array.isArray(t) && t.length === 12 && t.every((v) => typeof v === 'number')) {
      const temps = t as number[], cold = monthRun(temps.flatMap((v, i) => (v <= 0 ? [i] : []))), warm = monthRun(temps.flatMap((v, i) => (v >= 15 ? [i] : [])));
      const snow = typeof r.row.snowCm === 'number' ? r.row.snowCm : null;
      const showCold = !!cold && (winter || !summer), showWarm = !!warm && (summer || !winter);
      const stats = [...(showWarm ? [{ value: warm!, label: 'average of 15 °C or more', icon: 'sun' }] : []), ...(showCold ? [{ value: cold!, label: 'average at or below 0 °C', icon: 'calendar' }] : []), ...(showCold && snow ? [{ value: String(Math.round(snow)), unit: 'cm', label: 'of snow in a usual year', icon: 'chart' }] : [])];
      if (stats.length) add({ id: 'season', heading: `The season in ${p.name}`, icon: 'sun', paras: [rent ? 'Rent in season and you do not store it for the rest of the year.' : 'Post before the season starts, while people are still planning.'], stats }, r.source);
    }
  }
  if (!rent && fits(BULKY)) {
    const r = own('census'), d = r?.row.dwellingShare as Record<string, unknown> | undefined;
    const apt = d ? Object.entries(d).filter(([k, v]) => /apartment/i.test(k) && typeof v === 'number').reduce((n, [, v]) => n + (v as number), 0) : 0;
    if (r && apt >= 20) add({ id: 'homes', heading: 'Who has no room to store one', icon: 'home', paras: [`An apartment has little space for things used twice a year. ${r.city ? 'This is the figure for the whole city.' : ''}`.trim()],
      stats: [{ value: `${Math.round(apt)}%`, label: `of homes in ${r.city ? 'the city' : p.name} are apartments`, icon: 'building', meter: Math.min(1, apt / 100) },
        ...(typeof r.row.population === 'number' ? [{ value: r.row.population.toLocaleString('en-CA'), label: 'people live here (2021)', icon: 'users' }] : [])] }, r.source);
  }
  return { sections, sources };
}
