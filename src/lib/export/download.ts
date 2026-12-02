/**
 * Hand a generated file (PDF, Excel, receipt image) to the user, choosing what really works on each phone:
 *  - iPhone/iPad: the share sheet ("Save to Files", WhatsApp…). Direct blob downloads fail in an installed iOS app.
 *  - Android / desktop: a real download (Android saves it in Downloads with a notification; the share sheet
 *    often has no "save" option at all).
 *  - In-app browsers (Facebook, Messenger, Instagram, TikTok…) block downloads: we say so instead of failing silently.
 */
export type Delivery = 'shared' | 'downloaded';
export class OpenInBrowserError extends Error { constructor() { super('open_in_browser'); } }

export const isIOS = (ua = navigator.userAgent, touch = navigator.maxTouchPoints) => /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
export const isInAppBrowser = (ua = navigator.userAgent) => /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|MicroMessenger|TikTok|musical_ly|Snapchat|; wv\)/i.test(ua);

export async function deliver(data: Uint8Array | Blob, filename: string, type: string, preferShare = false): Promise<Delivery> {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const file = new File([blob], filename, { type });
  const canShare = !!navigator.canShare?.({ files: [file] });
  if (canShare && (isIOS() || preferShare || isInAppBrowser())) {
    try { await navigator.share({ files: [file], title: filename }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'shared'; }
  }
  if (isInAppBrowser()) throw new OpenInBrowserError();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  // slow phones may start reading the file late: keep the object URL alive for a minute
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'downloaded';
}
