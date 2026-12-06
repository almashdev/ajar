'use client';
import { useEffect, useRef, useState } from 'react';

// Scan an item label in the browser (the camera reads the QR code where the browser can), or type the code.
type Detector = { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
export function Scan() {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const start = () => { if ('BarcodeDetector' in window && navigator.mediaDevices) setOn(true); else setMsg('This browser cannot scan here. Open the label with the phone\u2019s camera app, or type the code.'); };
  useEffect(() => {
    if (!on) return;
    let stop = false; let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream; await video.current.play();
        const D = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        const det = new D({ formats: ['qr_code'] });
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          const m = found.map((f) => /\/u\/([A-Z2-9]{8})/.exec(f.rawValue)?.[1]).find(Boolean);
          if (m) { window.location.assign(new URL(`/u/${m}`, window.location.origin).href); return; }
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch { setOn(false); setMsg('The camera did not open. Allow the camera, or type the code.'); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [on]);
  return (
    <div className="stack">
      {on ? <video ref={video} muted playsInline style={{ width: '100%', maxWidth: 420, borderRadius: 12 }} aria-label="Camera" /> : <button type="button" className="btn btn--primary" onClick={start}>Scan with the camera</button>}
      {msg ? <p className="small muted" role="status">{msg}</p> : null}
      <form action="/u" method="get" className="row"><label className="field"><span>Code on the label</span><input name="code" pattern="[A-Za-z2-9]{8}" maxLength={8} autoCapitalize="characters" required /></label><button type="submit" className="btn btn--ghost ghost">Open</button></form>
    </div>
  );
}
