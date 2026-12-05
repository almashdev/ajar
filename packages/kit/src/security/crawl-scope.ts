// The crawl scope of a business: programmatic page trees (a page per place and term, per product variant...) multiply
// until a crawl costs more than the visitors do. A business lists its out-of-scope patterns once; the bot shield
// (createShield({ outOfScope })) and robots.txt generation both read the same list. No imports.
//
// Patterns: path templates where `*` is one segment and `**` is any rest, e.g. '/items/*/*/*/*' or '/t/**'.

export function scopeMatcher(patterns: readonly string[]): (path: string) => boolean {
  const res = patterns.map((p) => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]+').replace(/\u0000/g, '.*') + '/?$'));
  return (path) => res.some((r) => r.test(path));
}

/** Allow lines for robots.txt: exact landing pages (the `$` means nothing after). */
export function allowLines(landing: Iterable<string>): string[] {
  return [...landing].filter((p) => /^\/[a-z0-9/_-]+$/.test(p)).sort().map((p) => `${p}$`);
}
