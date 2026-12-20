// The Overpass query for rental businesses around a point: shops that rent, the *_rental amenities and tool hire.
// The database decides which of them become businesses (app.source_import).
export function overpassQuery(lat: number, lng: number, radiusM: number): string {
  if (![lat, lng, radiusM].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('bad point');
  const r = Math.min(Math.max(Math.round(radiusM), 500), 50_000);
  const at = `(around:${r},${lat.toFixed(5)},${lng.toFixed(5)})`;
  return `[out:json][timeout:55];(nwr["shop"="rental"]${at};nwr["amenity"~"^(bicycle_rental|boat_rental|car_rental|ski_rental)$"]${at};nwr["shop"="tool_hire"]${at};nwr["rental"]${at};);out center tags 500;`;
}
