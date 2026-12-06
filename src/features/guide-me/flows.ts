// Guide me in Ajar (0082; kit guide-me, as the Almash site has it): one step file a workflow (flows/*.json). The steps name
// data-guide="..." elements on the live screens; flows.test.ts checks every name is there. docs/guide-me-coverage.md
// lists the coverage.
import type { Flow } from '@almash/kit/src/guide-me/engine.ts';
import reviewListing from './flows/aj-review-listing.json';
import rentalHandover from './flows/aj-rental-handover.json';
import reportBug from './flows/aj-report-bug.json';
import triageBug from './flows/aj-triage-bug.json';
import listItem from './flows/aj-list-item.json';
import myRequest from './flows/aj-my-request.json';

export const FLOWS: Flow[] = [reviewListing, rentalHandover, reportBug, triageBug, listItem, myRequest] as Flow[];
