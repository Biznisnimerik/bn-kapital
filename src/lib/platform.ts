/** Opened from the Google Play app (Trusted Web Activity)?
 *  Google Play rule: a digital subscription bought inside a Play app must go through Google Play Billing,
 *  so the Play app shows no prices and no payment (decided 2026-12-09): people pay on the website.
 *  The Android app opens https://<host>/?src=play; Chrome also sends an android-app:// referrer.
 *  sessionStorage (not localStorage): Chrome shares storage with the TWA, the website must keep its payment page.
 *  A tapped push notification opens a fresh window with none of those markers: the page tells the service worker,
 *  which then adds ?src=play to the windows it opens. An installed PWA (from the browser) keeps its payment page. */
function detect(): boolean {
  try {
    const fromPlay = new URLSearchParams(location.search).get('src') === 'play' || document.referrer.startsWith('android-app://com.biznimerik.kapital');
    if (fromPlay) { sessionStorage.setItem('bn_play', '1'); navigator.serviceWorker?.ready.then((r) => r.active?.postMessage('bn_play')).catch(() => {}); }
    return sessionStorage.getItem('bn_play') === '1';
  } catch { return false; }
}
export const playApp = typeof window !== 'undefined' && detect();
