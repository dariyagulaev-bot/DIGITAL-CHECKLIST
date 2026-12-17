import { guessCategory } from '../../shared/catalog';

/**
 * Barcode scanning with the browser's BarcodeDetector (Chrome on Android). Product details come
 * from Open Food Facts, a free open database. Where scanning isn't supported the button is hidden.
 */

type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

export function barcodeSupported(): boolean {
  return 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

export async function scanBarcode(): Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
  const detector = new Ctor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).catch(() => { throw new Error('צריך לאשר גישה למצלמה'); });
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;inset:0;z-index:90;background:#000;display:grid;place-items:center';
  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  video.style.cssText = 'width:100%;height:100%;object-fit:cover';
  const close = document.createElement('button');
  close.textContent = 'ביטול';
  close.style.cssText = 'position:absolute;bottom:calc(env(safe-area-inset-bottom) + 28px);left:50%;transform:translateX(-50%);padding:12px 28px;border-radius:999px;border:0;font-size:17px;background:#fff;color:#000';
  const frame = document.createElement('div');
  frame.style.cssText = 'position:absolute;width:70%;height:22%;border:3px solid rgba(255,255,255,.85);border-radius:18px';
  wrap.append(video, frame, close);
  document.body.append(wrap);
  await video.play();
  return new Promise(resolve => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      stream.getTracks().forEach(t => t.stop());
      wrap.remove();
      resolve(v);
    };
    close.onclick = () => finish(null);
    const loop = async () => {
      if (done) return;
      try {
        const codes = await detector.detect(video);
        if (codes[0]?.rawValue) return finish(codes[0].rawValue);
      } catch { /* keep trying */ }
      setTimeout(loop, 250);
    };
    void loop();
    setTimeout(() => finish(null), 45000);
  });
}

export async function lookupBarcode(code: string): Promise<{ name: string; brand?: string; category?: string } | null> {
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_he,brands`);
    if (!res.ok) return null;
    const j = await res.json();
    const p = j.product;
    const name = p?.product_name_he || p?.product_name;
    if (!name) return null;
    return { name, brand: p.brands?.split(',')[0]?.trim(), category: guessCategory(name) };
  } catch { return null; }
}
