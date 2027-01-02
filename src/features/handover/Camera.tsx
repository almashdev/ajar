'use client';
import { useEffect, useRef } from 'react';

// The camera of the page, reading codes where the browser can. Every scan on the site uses this one: an item label, a serial number.
export interface Code { rawValue: string; format: string }
type Detector = { detect: (v: HTMLVideoElement) => Promise<Code[]> };
export const canScan = (): boolean => 'BarcodeDetector' in window && !!navigator.mediaDevices;
/** `onCodes` gets what is in view, every 0.3 seconds, until it answers true. Hand it functions that stay the same between renders. */
export function Camera({ formats, onCodes, onFail }: { formats: readonly string[]; onCodes: (codes: Code[]) => boolean; onFail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let stop = false; let stream: MediaStream | null = null;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop) { s.getTracks().forEach((t) => t.stop()); return; } // closed while the phone asked for the camera
        stream = s;
        if (!video.current) return;
        video.current.srcObject = stream; await video.current.play();
        const D = (window as unknown as { BarcodeDetector: (new (o: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
        const known = await D.getSupportedFormats?.() ?? formats;
        const det = new D({ formats: formats.filter((f) => known.includes(f)) });
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          if (!stop && found.length && onCodes(found)) return;
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch { if (!stop) onFail(); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [formats, onCodes, onFail]);
  return <video ref={video} muted playsInline style={{ width: '100%', maxWidth: 420, borderRadius: 12 }} aria-label="Camera" />;
}
