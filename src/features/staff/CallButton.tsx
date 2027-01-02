import { Form } from '@/features/forms/Form';
import { callOnSharedLine, showNumber } from '@/server/actions/call';
import { sayPhone } from '@/lib/format';

type Who = { kind: 'lead' | 'account' | 'request' | /** the renter of a request that was passed on */ 'ask'; id: string; side?: 'renter' | 'lister' };
const Ids = ({ kind, id, side }: Who) => <><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />{side ? <input type="hidden" name="side" value={side} /> : null}</>;
// Call on the shared line: opens the call in the hub's browser phone (never your own number). The number stays on the server.
export function CallButton({ label = 'Call', ...who }: Who & { label?: string }) {
  return <Form action={callOnSharedLine} submit={label} busyText="Opening" variant="sm" className="inline" testId="call-shared-line"><Ids {...who} /></Form>;
}
/** A customer's number as the database gives it to this role (REQ-150): whole, or its last two digits with a button that shows it
 *  and writes that in the log. Never a link that dials from your own phone. */
export function PhoneLine({ phone, label, bare = false, ...who }: Who & { phone: string; label?: string; /** the number is already on the page beside it */ bare?: boolean }) {
  return <span className="row" data-testid="phone-line">{bare ? null : <span>{sayPhone(phone)}</span>}<CallButton {...who} label={label} />
    {phone.includes('•') ? <Form action={showNumber} submit="Show the number" busyText="Opening" variant="ghost sm" className="inline" testId="show-number"><Ids {...who} /></Form> : null}</span>;
}
