// REQ-083: the public menu, built by the kit's SiteMenu. Ajar shows both sides (renters and listers) openly.
import type { MenuItem } from '@almash/kit/site-menu';

export const MENU: MenuItem[] = [
  { label: 'Rent', href: '/rent', allLabel: 'Browse rentals', hint: 'Everything you can rent near you', children: [
    { label: 'Browse rentals', href: '/rent' }, { label: 'Pick a kind', href: '/pick' }, { label: 'Cars', href: '/cars-for-rent' }, { label: 'Stays, boats and chauffeurs', href: '/stays-boats-chauffeurs' }, { label: 'Rental shops', href: '/shops' }, { label: 'Catalogue', href: '/catalogue' }, { label: 'Collections', href: '/collections' }, { label: 'Places', href: '/where' }, { label: 'Buy instead', href: '/buy' },
  ] },
  { label: 'List your items', href: '/list-your-items', allLabel: 'How listing works', hint: 'Earn from what you own', children: [
    { label: 'Start listing', href: '/list-your-items' }, { label: 'Become a lister', href: '/become-a-lister' },
  ] },
  { label: 'How it works', href: '/how-it-works' },
  { label: 'Resources', href: '/guide', allLabel: 'Renter guide', children: [
    { label: 'Guide', href: '/guide' }, { label: 'Blog', href: '/blog' }, { label: 'Compare', href: '/compare' },
    { label: 'Trust and safety', href: '/trust-and-safety' }, { label: 'FAQ', href: '/faq' }, { label: 'Contact', href: '/contact' },
  ] },
];
