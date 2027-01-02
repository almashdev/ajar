// What Ajar offers beside its categories, one list for every page that shows the whole offer (platform REQ-012): the line under the
// breadcrumbs (CategoryBar) and the category list of the feed. tests/lint/offer-list.test.mjs fails when a page family shows neither.
export const OFFERS: ReadonlyArray<readonly [label: string, href: string]> = [
  ['Cars', '/cars-for-rent'], ['Rental shops', '/shops'], ['Buy from listers', '/buy'], ['List your items', '/list-your-items']
];
