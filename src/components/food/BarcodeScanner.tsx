import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';

/** SCAN A BARCODE (Food, 2026-12-05). The phone's camera reads it ON THE
 *  DEVICE — the browser's own BarcodeDetector where it exists (Chrome on
 *  Android/Mac), else the zxing reader we host ourselves (/zxing — never a
 *  CDN), which is what makes iPhones work. Nothing leaves the phone but the
 *  digits. A typed number is always the fallback. */
type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

async function makeDetector(): Promise<Detector> {
  const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
  const native = (window as unknown as { BarcodeDetector?: { new (o: unknown): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (native) {
    try {
      const ok = (await native.getSupportedFormats?.()) ?? formats;
      if (ok.some((f) => formats.includes(f))) return new native({ formats: formats.filter((f) => ok.includes(f)) });
    } catch { /* fall through to the hosted reader */ }
  }
  const mod = await import('barcode-detector/ponyfill');
  mod.setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? '/zxing/zxing_reader.wasm' : prefix + path) });
  return new mod.BarcodeDetector({ formats: formats as never }) as unknown as Detector;
}

export default function BarcodeScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [typed, setTyped] = useState('');
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stop) return;
        const v = video.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play().catch(() => {});
        const det = await makeDetector();
        const tick = async () => {
          if (stop || done.current) return;
          if (v.readyState >= 2) {
            try {
              const hits = await det.detect(v);
              const code = hits.map((h) => h.rawValue.replace(/\D/g, '')).find((c) => c.length >= 6 && c.length <= 14);
              if (code && !done.current) { done.current = true; onCode(code); return; }
            } catch { /* a frame that couldn't be read */ }
          }
          timer = window.setTimeout(tick, 250);
        };
        tick();
      } catch (e) {
        const name = (e as { name?: string }).name;
        setErr(name === 'NotAllowedError' ? 'Lichen can’t use your camera — allow it in your browser settings, or type the number under the barcode.'
          : 'The camera isn’t available here — type the number under the barcode.');
      }
    })();
    return () => { stop = true; window.clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onCode]);

  return (
    <div className="pantry__scan" role="dialog" aria-label="Scan a barcode">
      <div className="pantry__scan-card">
        <div className="pantry__scan-head">
          <span><Icon name="barcode" size={16} /> Scan a barcode</span>
          <button className="pantry__x" onClick={onClose} aria-label="Close">×</button>
        </div>
        {!err && <div className="pantry__scan-frame"><video ref={video} playsInline muted /><span className="pantry__scan-line" /></div>}
        {err ? <p className="pantry__note">{err}</p> : <p className="pantry__fine">Hold the barcode inside the frame. It’s read on your phone; only the number is looked up.</p>}
        <form className="pantry__scan-type" onSubmit={(e) => { e.preventDefault(); const c = typed.replace(/\D/g, ''); if (c.length >= 6) { done.current = true; onCode(c); } }}>
          <input inputMode="numeric" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="Or type the number" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button type="submit" disabled={typed.replace(/\D/g, '').length < 6}>Look up</button>
        </form>
      </div>
    </div>
  );
}
