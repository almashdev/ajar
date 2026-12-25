import { OwedList } from '@almash/kit/payments/OwedList';
import type { OwedRow } from '@almash/kit/payments/owed';
import { day, money } from '@/lib/format';
import { Form } from '@/features/forms/Form';
import { payOwed } from '@/server/actions/pay';

/** Still to pay in Ajar's look: each open amount with its own Pay button. */
export const Owed = ({ rows }: { rows: OwedRow[] }) => (
  <OwedList rows={rows} money={money} day={day} look={{ box: 'owed', head: 'sec-head', list: 'now', text: 'owed-t', name: 'owed-n', overdue: 'owed-late', pay: 'btn btn--primary btn--sm sm' }}
    renderPay={(r) => <Form action={payOwed} submit={`Pay ${money(r.cents, r.currency)}`} busyText="Opening" variant="sm" className="" testId={`pay-${r.key}`}><input type="hidden" name="reference" value={r.key} /></Form>} />
);
