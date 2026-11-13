export type Tier = 'single' | 'upper' | 'lower';

/** The designation in the official name ("Township of Ajax" -> Township). Taken from the name, not from a Statistics Canada code. */
export type CsdType = 'City' | 'Town' | 'Township' | 'Municipality' | 'Village' | 'County' | 'Regional Municipality' | 'District Municipality' | 'United Counties';

export type Place = {
  slug: string;
  /** Name without the designation: "Addington Highlands". */
  name: string;
  /** As the province publishes it: "Addington Highlands, Township of". */
  officialName: string;
  tier: Tier;
  /** Slug of the upper-tier municipality. Set for lower tier only. */
  parent: string | null;
  /** The county, region or district the municipality sits in, as the province lists it. Set for every tier. */
  area: string;
  csdType: CsdType;
  /** 2021 census. Null until a named source supplies it (the list the kit is built from has no population). */
  population: number | null;
  lat: number | null;
  lng: number | null;
};

/** Facts a business adds from a source it can name. Never guess: leave a place out and it stays null. */
export type GeoFacts = { population?: number | null; lat?: number | null; lng?: number | null };
