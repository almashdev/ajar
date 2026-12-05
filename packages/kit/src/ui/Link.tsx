'use client';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { forwardRef, type ComponentProps } from 'react';

// A link to the page you are on (a tab, a filter, a sort: only the search parameters change) does not scroll back to
// the top. A link to another page does. Pass scroll to decide by hand.
function staysOnPage(href: ComponentProps<typeof NextLink>['href'], path: string | null): boolean {
  const h = typeof href === 'string' ? href : href.pathname ?? '';
  return !!path && (h.startsWith('?') || h.split(/[?#]/)[0] === path);
}
const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function Link({ scroll, href, ...rest }, ref) {
  const path = usePathname();
  return <NextLink ref={ref} href={href} scroll={scroll ?? (staysOnPage(href, path) ? false : undefined)} {...rest} />;
});
export default Link;
