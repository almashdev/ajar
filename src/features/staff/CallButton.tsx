import { Form } from '@/features/forms/Form';
import { callOnSharedLine } from '@/server/actions/call';

// Call on the shared line: opens the call in the hub's browser phone (never your own number). The number stays on the server.
export function CallButton({ kind, id, side, label = 'Call' }: { kind: 'lead' | 'account' | 'request'; id: string; side?: 'renter' | 'lister'; label?: string }) {
  return (
    <Form action={callOnSharedLine} submit={label} busyText="Opening" variant="sm" className="inline" testId="call-shared-line">
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />{side ? <input type="hidden" name="side" value={side} /> : null}
    </Form>
  );
}
