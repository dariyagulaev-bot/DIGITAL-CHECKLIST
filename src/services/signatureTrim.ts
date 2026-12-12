/**
 * Signature whitespace trimming. The signature pad captures the WHOLE pad (a
 * wide white canvas with a small dark scribble), so the ink looks tiny wherever
 * it is displayed inside a fixed box. Cropping the image to the ink's bounding
 * box makes the signature fill its box and read clearly — on certificates, in
 * forms and in PDFs. Pure canvas, fully offline. Every access is guarded so a
 * failure simply returns the original image.
 */

const INK_PAD = 10; // px of breathing room kept around the ink

/** Crop a canvas to the bounding box of its non-white (ink) pixels. */
export function trimSignatureFromCanvas(canvas: HTMLCanvasElement, pad = INK_PAD): string {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas.toDataURL('image/png');
    const W = canvas.width;
    const H = canvas.height;
    if (!W || !H) return canvas.toDataURL('image/png');
    const { data } = ctx.getImageData(0, 0, W, H);
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const a = data[i + 3];
        // "ink" = visible and clearly darker than the white background.
        if (a > 12 && (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return canvas.toDataURL('image/png'); // empty
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(W - 1, maxX + pad);
    maxY = Math.min(H - 1, maxY + pad);
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    if (!octx) return canvas.toDataURL('image/png');
    octx.drawImage(canvas, minX, minY, w, h, 0, 0, w, h);
    return out.toDataURL('image/png');
  } catch {
    return canvas.toDataURL('image/png');
  }
}

/** Load a signature data URL, crop it to the ink, and return the cropped URL.
 *  Resolves to the original on any failure (or when it is already tight). */
export function trimSignatureDataUrl(dataUrl: string | undefined, pad = INK_PAD): Promise<string | undefined> {
  return new Promise((resolve) => {
    if (!dataUrl) return resolve(dataUrl);
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth || img.width;
          c.height = img.naturalHeight || img.height;
          const ctx = c.getContext('2d');
          if (!ctx) return resolve(dataUrl);
          ctx.drawImage(img, 0, 0);
          resolve(trimSignatureFromCanvas(c, pad));
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
}
