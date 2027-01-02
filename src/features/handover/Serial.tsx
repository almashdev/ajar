'use client';
import { useCallback, useState } from 'react';
import { Form } from '@/features/forms/Form';
import { handoverSerial, unitSerial } from '@/server/actions/serial';
import { Camera, canScan, type Code } from './Camera';
import { readSerial, SERIAL_FORMATS, type SerialRead } from './serial-words';

/** The number of one item: typed, or read by the camera. Several codes stand on one label, so the person picks the number and sees what was read. */
function SerialField({ value }: { value: string | null }) {
  const [v, setV] = useState(value ?? ''), [by, setBy] = useState<'typed' | 'camera'>('typed'), [on, setOn] = useState(false), [msg, setMsg] = useState<string | null>(null), [found, setFound] = useState<SerialRead[]>([]);
  const codes = useCallback((c: Code[]) => {
    const all = c.map((x) => readSerial(x.rawValue, x.format)), good = [...new Map(all.filter((x) => x.value).map((x) => [x.value, x])).values()];
    if (!good.length) { setMsg(all[0]!.words); return false; }
    setFound(good); setMsg(null); setOn(false);
    return true;
  }, []);
  const fail = useCallback(() => { setOn(false); setMsg('The camera did not open. Allow the camera, or type the number.'); }, []);
  const start = () => { setFound([]); setMsg(null); if (canScan()) setOn(true); else setMsg('This browser cannot read a barcode. Type the number as it is printed.'); };
  return (
    <div className="stack">
      <label className="field"><span>Serial number or IMEI</span><input name="serial" value={v} onChange={(e) => { setV(e.target.value); setBy('typed'); }} maxLength={40} autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
      <input type="hidden" name="read" value={by} />
      {on ? <><Camera formats={SERIAL_FORMATS} onCodes={codes} onFail={fail} /><button type="button" className="btn btn--ghost ghost sm" onClick={() => setOn(false)}>Close the camera</button></>
        : <div><button type="button" className="btn btn--ghost ghost sm" onClick={start} data-testid="serial-scan">Read it with the camera</button></div>}
      {found.map((f) => <div key={f.value} className="note" data-testid="serial-read"><p style={{ margin: 0 }}>{f.words}</p><button type="button" className="btn btn--primary btn--sm sm" style={{ marginTop: 8 }} onClick={() => { setV(f.value!); setBy('camera'); setFound([]); }}>Use {f.value}</button></div>)}
      <p className="small muted" role="status">{msg}</p>
    </div>
  );
}
export interface SerialUnit { title: string; n: number; code: string; units: number; serial: string | null }
/** On the lister's item labels: the number of each unit. */
export function UnitSerials({ units }: { units: SerialUnit[] }) {
  const [code, setCode] = useState(units[0]!.code), u = units.find((x) => x.code === code) ?? units[0]!;
  return (
    <Form action={unitSerial} submit="Save the number" busyText="Saving" testId="unit-serial">
      <label className="field"><span>Item</span><select name="code" value={u.code} onChange={(e) => setCode(e.target.value)}>{units.map((x) => <option key={x.code} value={x.code}>{x.title || 'Untitled draft'}{x.units > 1 ? `, unit ${x.n}` : ''}</option>)}</select></label>
      <SerialField key={`${u.code}:${u.serial ?? ''}`} value={u.serial} />
    </Form>
  );
}
/** On a pickup or return check that is not finished. */
export function CheckSerial({ request, stage, serial }: { request: string; stage: string; serial: string | null }) {
  return (
    <Form action={handoverSerial} submit="Save the number" busyText="Saving" testId="check-serial">
      <input type="hidden" name="id" value={request} /><input type="hidden" name="stage" value={stage} />
      <SerialField key={serial ?? ''} value={serial} />
    </Form>
  );
}
