import qrcode from 'qrcode-generator';

/** Link printed in each receipt's QR code: any phone camera opens the check page, already filled in. */
export const verifyUrl = (receiptNo: string, code: string, origin = location.origin): string =>
  `${origin}/#/verify?no=${encodeURIComponent(receiptNo)}&code=${encodeURIComponent(code)}`;

/** Read a scanned QR text (our verify link) back into receipt number + code. */
export function parseVerifyText(text: string): { no: string; code: string } | null {
  try {
    const hash = new URL(text.trim()).hash, q = hash.includes('?') ? new URLSearchParams(hash.slice(hash.indexOf('?') + 1)) : null;
    const no = q?.get('no') ?? '', code = q?.get('code') ?? '';
    return /^BNK-\d{8}-\d{6}$/i.test(no) && /^[0-9A-F]{8}$/i.test(code) ? { no: no.toUpperCase(), code: code.toUpperCase() } : null;
  } catch { return null; }
}

function matrix(text: string) {
  const q = qrcode(0, 'M');           // auto size, medium error correction (survives a crumpled print / cracked screen)
  q.addData(text, 'Byte'); q.make();
  return { n: q.getModuleCount(), dark: (r: number, c: number) => q.isDark(r, c) };
}

/** SVG path (one module = 1 unit) for crisp on-screen rendering; the viewBox includes a 4-module quiet zone. */
export function qrSvgPath(text: string): { d: string; size: number } {
  const { n, dark } = matrix(text);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (dark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return { d, size: n + 8 };
}

/** Draw the QR on a canvas (the shareable receipt image). */
export function drawQr(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number): void {
  const { n, dark } = matrix(text), cell = px / (n + 8);
  g.fillStyle = '#fff'; g.fillRect(x, y, px, px);
  g.fillStyle = '#0e1a2e';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (dark(r, c)) g.fillRect(Math.round(x + (c + 4) * cell), Math.round(y + (r + 4) * cell), Math.ceil(cell), Math.ceil(cell));
}
