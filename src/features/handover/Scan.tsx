'use client';
import { useCallback, useState } from 'react';
import { Camera, canScan, type Code } from './Camera';

// Scan an item label in the browser (the camera reads the QR code where the browser can), or type the code.
const QR = ['qr_code'];
export function Scan() {
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const start = () => { if (canScan()) setOn(true); else setMsg('This browser cannot scan here. Open the label with the phone\u2019s camera app, or type the code.'); };
  const read = useCallback((codes: Code[]) => {
    const m = codes.map((f) => /\/u\/([A-Z2-9]{8})/.exec(f.rawValue)?.[1]).find(Boolean);
    if (m) window.location.assign(new URL(`/u/${m}`, window.location.origin).href);
    return !!m;
  }, []);
  const fail = useCallback(() => { setOn(false); setMsg('The camera did not open. Allow the camera, or type the code.'); }, []);
  return (
    <div className="stack">
      {on ? <Camera formats={QR} onCodes={read} onFail={fail} /> : <button type="button" className="btn btn--primary" onClick={start}>Scan with the camera</button>}
      {msg ? <p className="small muted" role="status">{msg}</p> : null}
      <form action="/u" method="get" className="row"><label className="field"><span>Code on the label</span><input name="code" pattern="[A-Za-z2-9]{8}" maxLength={8} autoCapitalize="characters" required /></label><button type="submit" className="btn btn--ghost ghost">Open</button></form>
    </div>
  );
}
