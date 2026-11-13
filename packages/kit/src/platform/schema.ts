// The schema marker (spec section 3): migrations end by writing the newest migration number into app.schema_marker;
// the app declares the number it needs. A deploy where they differ is not served: /health says so and the hub shows it,
// and the internal API sends x-almash-schema so the hub can see which schema each app runs.
export const SCHEMA_HEADER = 'x-almash-schema';
export type SchemaCheck = { ok: true } | { ok: false; reason: 'behind' | 'ahead' | 'unknown'; message: string };
export function checkSchema(expected: number, actual: number | null | undefined): SchemaCheck {
  if (actual === null || actual === undefined || !Number.isFinite(actual)) return { ok: false, reason: 'unknown', message: 'The database did not report its schema version.' };
  if (actual < expected) return { ok: false, reason: 'behind', message: `The database is at ${actual}; this release needs ${expected}. Run the migrations first.` };
  if (actual > expected) return { ok: false, reason: 'ahead', message: `The database is at ${actual}, ahead of this release (${expected}). Deploy the newer release.` };
  return { ok: true };
}
