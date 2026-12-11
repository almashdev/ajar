import 'server-only';
import type { RenderProvider } from '@almash/kit/photos';

// Listing photo renders. Owner rule (Dec 5 to 7): photo work never goes through an AI API. Renders wait in the queue and the
// growth role agent does them with the Gemini subscription in the browser. No provider here, so nothing is claimed and nothing is spent.
/** The providers, in order: none. */
export function renderProviders(): RenderProvider[] {
  return [];
}
