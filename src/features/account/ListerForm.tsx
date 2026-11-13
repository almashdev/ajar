'use client';
import { useState } from 'react';
import { Form } from '@/features/forms/Form';
import { becomeLister } from '@/server/actions/auth';

export interface ListerField { key: string; label: string; help: string | null; kind: 'text' | 'textarea' | 'phone' | 'categories'; lister_type: 'all' | 'individual' | 'business'; state: 'required' | 'optional' }
export function ListerForm({ fields, categories, current }: { fields: ListerField[]; categories: Array<[string, string]>; current: { type: string; answers: Record<string, string> } }) {
  const [type, setType] = useState(current.type === 'business' ? 'business' : 'individual');
  const shown = fields.filter((f) => f.lister_type === 'all' || f.lister_type === type);
  return (
    <Form action={becomeLister} submit="Save my lister profile" testId="lister-form">
      <fieldset><legend>I am listing as</legend>
        <label className="check"><input type="radio" name="type" value="individual" checked={type === 'individual'} onChange={() => setType('individual')} /><span>A person</span></label>
        <label className="check"><input type="radio" name="type" value="business" checked={type === 'business'} onChange={() => setType('business')} /><span>A business</span></label>
      </fieldset>
      {shown.map((f) => {
        const name = `f_${f.key}`, req = f.state === 'required', label = <span>{f.label}{req ? '' : ' (optional)'}</span>;
        if (f.kind === 'categories') return (
          <fieldset key={f.key}><legend>{f.label}{req ? '' : ' (optional)'}</legend>
            {categories.map(([id, n]) => <label className="check" key={id}><input type="checkbox" name={name} value={n} defaultChecked={(current.answers[f.key] ?? '').includes(n)} /><span>{n}</span></label>)}
          </fieldset>);
        return (
          <label className="field" key={f.key}>{label}
            {f.kind === 'textarea' ? <textarea name={name} required={req} defaultValue={current.answers[f.key] ?? ''} maxLength={1000} />
              : <input type={f.kind === 'phone' ? 'tel' : 'text'} name={name} required={req} defaultValue={current.answers[f.key] ?? ''} autoComplete={f.kind === 'phone' ? 'tel' : 'off'} maxLength={200} />}
            {f.help ? <small>{f.help}</small> : null}
          </label>);
      })}
    </Form>
  );
}
