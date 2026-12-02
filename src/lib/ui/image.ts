/**
 * Shrink a photo before upload (a phone screenshot is often 1–4 MB; mobile data is expensive in Haiti).
 * Longest side 1600 px, JPEG ~0.8: a MonCash/NatCash receipt stays perfectly readable at ~150–300 KB.
 */
export async function compressImage(file: File, max = 1600, quality = 0.8): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) throw new Error('not_an_image');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error('not_an_image')); img.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // transparent PNG -> white, not black
    g.drawImage(img, 0, 0, c.width, c.height);
    const out: Blob | null = await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
    if (!out) throw new Error('not_an_image');
    return out;
  } finally { URL.revokeObjectURL(url); }
}
