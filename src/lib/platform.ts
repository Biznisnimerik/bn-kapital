/** Opened from the Google Play app (Trusted Web Activity)?
 *  Google Play rule: a digital subscription bought inside a Play app must go through Google Play Billing,
 *  so the Play app shows no prices and no payment (decided 2026-12-09): people pay on the website.
 *  The Android app opens https://<host>/?src=play; Chrome also sends an android-app:// referrer.
 *  sessionStorage (not localStorage): Chrome shares storage with the TWA, the website must keep its payment page. */
function detect(): boolean {
  try {
    const fromPlay = new URLSearchParams(location.search).get('src') === 'play' || document.referrer.startsWith('android-app://com.biznimerik.kapital');
    if (fromPlay) sessionStorage.setItem('bn_play', '1');
    return sessionStorage.getItem('bn_play') === '1';
  } catch { return false; }
}
export const playApp = typeof window !== 'undefined' && detect();
