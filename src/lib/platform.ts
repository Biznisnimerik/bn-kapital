/** Opened from the Google Play app (Trusted Web Activity)?
 *  Google Play rule: a digital subscription bought inside a Play app must go through Google Play Billing,
 *  so the Play app shows no prices and no payment (decided 2026-12-09): people pay on the website.
 *  The Android app opens https://<host>/?src=play; Chrome also sends an android-app:// referrer.
 *  sessionStorage (not localStorage): Chrome shares storage with the TWA, the website must keep its payment page.
 *  A tapped push notification opens a fresh window with none of those markers, so any standalone window on
 *  Android also counts (the TWA runs standalone). An Android user who installed the PWA from the browser then
 *  pays on the website in the browser too, which is the safe side of the Play rule. */
function detect(): boolean {
  try {
    const fromPlay = new URLSearchParams(location.search).get('src') === 'play' || document.referrer.startsWith('android-app://com.biznimerik.kapital');
    if (fromPlay) sessionStorage.setItem('bn_play', '1');
    if (sessionStorage.getItem('bn_play') === '1') return true;
    return /Android/i.test(navigator.userAgent) && matchMedia('(display-mode: standalone)').matches;
  } catch { return false; }
}
export const playApp = typeof window !== 'undefined' && detect();
