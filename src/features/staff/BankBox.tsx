'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BankReceipts, type BankReceiptData } from '@almash/kit/payments/BankReceipts';
import { Said } from '@almash/kit/ui/said';
import { money, when } from '@/lib/format';
import { staffDo } from '@/server/actions/staff';
import type { Result } from '@/features/forms/Form';

/** The e-Transfers our bank wrote about (0268). The kit draws the list; here are Ajar's words, its buttons and the answer. */
export function BankBox({ data }: { data: BankReceiptData }) {
  const [res, setRes] = useState<Result | null>(null);
  const router = useRouter();
  const act = (name: string, done: (f: FormData) => string) => async (f: FormData) => {
    f.set('_do', name); f.set('_done', done(f));
    const r = await staffDo(f).catch((): Result => ({ ok: false, message: 'That did not work. Check your connection and try again.' }));
    setRes(r); router.refresh();
  };
  return (
    <section id="bank" data-testid="bank-box"><h2>e-Transfers from the bank</h2>
      <BankReceipts data={data} money={(c) => money(c)} time={when}
        settle={act('bank_receipt_settle', (f) => f.get('do') === 'record' ? 'Recorded. The payer gets a receipt by email.' : 'Put aside.')}
        setSwitch={act('bank_receipt_switch', (f) => f.get('on') ? 'Proven e-Transfers are recorded by themselves now.' : 'Every e-Transfer waits for a person now.')}
        look={{ box: 'bank', list: 'bank-list', row: 'card stack', title: 'bank-sum', note: 'small muted', warn: 'note bad', form: 'bank-form', main: 'btn btn--primary btn--sm sm', plain: 'btn btn--ghost btn--sm ghost sm' }} />
      {res?.ok ? <Said text={res.message} at={res} className="note ok" /> : res ? <p className="note bad" role="alert">{res.message}</p> : null}
    </section>
  );
}
