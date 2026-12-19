import Link from 'next/link';
import { fetchFleet, FleetCars } from '@almash/kit/fleet-source';
import '@almash/kit/fleet-source/fleet-source.css';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';

// REQ-104 and REQ-105: in the GTA, car rentals are booked through CarmaCars.ca.
export const generateMetadata = () => pageMeta(SITE, { title: 'Cars for rent in Toronto and the GTA', description: 'Rent a car in Toronto and the GTA. Every car is booked through CarmaCars.ca, with the price and photos shown before you ask.', path: '/cars-for-rent' });
export const revalidate = 300;

export default async function CarsForRent() {
  const cars = await fetchFleet('ajar');
  return (
    <Page title="Cars for rent in Toronto and the GTA" path="/cars-for-rent" lead="In the Greater Toronto Area, all car rentals are booked through CarmaCars.ca. Pick a car here and finish the booking there.">
      {cars.length ? <FleetCars cars={cars} heading="Cars you can book now" /> : <p>The car list is loading. Please check again in a minute.</p>}
      <p>Looking for something else, like tools, cameras or party supplies? <Link href="/rent">Browse all rentals</Link>.</p>
    </Page>
  );
}
