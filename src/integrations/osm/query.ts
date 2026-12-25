import { plainSite } from '@almash/kit/supply/kinds';

// The Overpass query for rental businesses around a point: shops that rent, the *_rental amenities and tool hire.
// One box for the whole query (a circle on each clause was slow enough to time out on the public servers).
// The database decides which of them become businesses (app.source_import).
export function overpassQuery(lat: number, lng: number, radiusM: number): string {
  if (![lat, lng, radiusM].every(Number.isFinite) || Math.abs(lat) > 80 || Math.abs(lng) > 180) throw new Error('bad point');
  const r = Math.min(Math.max(Math.round(radiusM), 500), 50_000);
  const dLat = r / 111_320; const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  const box = [lat - dLat, lng - dLng, lat + dLat, lng + dLng].map((x) => x.toFixed(4)).join(',');
  return `[out:json][timeout:35][bbox:${box}];(nwr["shop"="rental"];nwr["amenity"~"^(bicycle_rental|boat_rental|car_rental|ski_rental)$"];nwr["shop"="tool_hire"];nwr["rental"];nwr["service:bicycle:rental"="yes"];);out center tags 500;`;
}

/** The message in an Overpass error page (HTML or XML, sometimes sent with status 200), for the outcome line. */
export function overpassError(body: string): string {
  const text = body.replace(/<(head|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return (/(?:runtime|parse|static) error[^.]*/i.exec(text)?.[0] ?? text).slice(0, 90) || 'not JSON';
}

/** The answer with only websites that a browser reads as a person does (kit plainSite): anybody can write one on the map. */
export function plainSites(elements: unknown[]): unknown[] {
  return elements.map((e) => {
    const tags = (e as { tags?: Record<string, string> } | null)?.tags;
    if (!tags?.website && !tags?.['contact:website']) return e;
    const { website, 'contact:website': other, ...rest } = tags, site = plainSite(website) ?? plainSite(other);
    return { ...(e as object), tags: site ? { ...rest, website: site } : rest };
  });
}
