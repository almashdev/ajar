// The Ajar email brand: one theme for every email this business sends (owner rule). Names, colours, sender and footer
// live here; a template never styles itself.
export const BRAND = {
  name: 'Ajar',
  domain: 'ajar.rent',
  tagline: 'Rent anything from people nearby.',
  nameLine: 'Ajar, from the Arabic for rent: open the door to anything, for as long as you need it.',
  legal: 'Ajar is a brand of Almash Corp, Toronto, Ontario, Canada.',
  colors: { ink: '#12322B', paper: '#FBF6EC', card: '#FFFFFF', accent: '#E8A33D', jade: '#1F6F57', text: '#1F2A27', muted: '#5F6B67', line: '#E6DFD0' },
  font: "Outfit, 'Century Gothic', Futura, 'Avenir Next', Arial, sans-serif",
  bodyFont: "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
} as const;
/** The legal line, with the mailing address of Admin settings once it is written there. */
export const legalLine = (address?: string | null): string => (address?.trim() ? `Ajar is a brand of Almash Corp, ${address.trim().replace(/\.$/, '')}.` : BRAND.legal);
/** Names and colours of other brands that must never appear in an Ajar email (checked by emails/check.mjs). */
export const FOREIGN_MARKS = ['CarmaCars', 'carmacars', 'Zillions', 'CleanGuys', 'TokenRocket', 'PiggyBank', 'Boook', 'AdRunners', '#D0111B'] as const;
