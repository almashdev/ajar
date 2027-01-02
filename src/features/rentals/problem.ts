// Something went wrong during a rental: what the renter picks, and what to do first. The same words on the website and in the app.
export const PROBLEMS: Array<[string, string]> = [['danger', 'Someone is hurt or in danger'], ['broken', 'It does not work'], ['damaged', 'It was damaged'], ['lost', 'It is lost or stolen'], ['other', 'Something else']];
export const PROBLEM_STEPS: string[] = [
  'Someone is hurt or in danger: call 911 first.',
  'Stop using the item and keep it where it is safe.',
  'Take photos now, and keep them.',
  'Wait for the lister\'s yes before anybody repairs it.',
  'Lost or stolen: report it to the police and keep the report number.'];
/** Two people who blocked each other: only our team reads the report (app.api_rental_incident). */
export const problemLead = (teamOnly?: boolean): string => (teamOnly ? 'Tell us here. Our team calls you. Only our team sees what you write.' : 'Tell us here. Our team calls you, and the lister sees what you write.');
/** What the rental page knows about the return and about help (app.rental_help). */
export interface RentalBack { back_by: string; agreed: boolean; can_later: boolean; later_hours: number; can_report: boolean; team_only?: boolean }
export const laterLead = (b: RentalBack): string => `It is due back by ${b.back_by.replace(/\.$/, '')}. Give up to ${b.later_hours} hours more, free of charge. The renter gets an email, and the late reminders wait for the new time.`;
/** The state of extra days in a few words. */
export const EXTENSION_STATE: Record<string, string> = { asked: 'Waiting for the lister', accepted: 'Agreed, being charged', declined: 'Declined', lapsed: 'Ran out of time', paid: 'Extended', failed: 'The card was not charged', cancelled: 'Withdrawn' };
export const extensionState = (x: { status: string; to_pay?: boolean; pay_by?: string | null }, when: (iso: string) => string): string => (x.status === 'accepted' && x.to_pay ? `Agreed, waiting for the payment${x.pay_by ? ` until ${when(x.pay_by)}` : ''}` : EXTENSION_STATE[x.status] ?? x.status);
export const extensionLead = (atOnce: boolean): string => (atOnce ? 'The extra days cost the price a day you booked at, with the usual fees. Are they available? Then they are agreed at once, and you pay on this page. Nothing is charged by itself.' : 'The extra days cost the price a day you booked at, with the usual fees. Nothing is charged until the lister agrees.');
