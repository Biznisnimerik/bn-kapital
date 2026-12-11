/** The client's personal link (#/p/TOKEN) is remembered on this phone: the installed app opens their part directly. */
const K = 'bnk_portal';
export const rememberPortal = (token: string) => { try { localStorage.setItem(K, token); } catch { /* storage unavailable */ } };
export const savedPortal = (): string | null => { try { return localStorage.getItem(K); } catch { return null; } };
export const forgetPortal = () => { try { localStorage.removeItem(K); } catch { /* storage unavailable */ } };

/** Chrome's install prompt fires once, early: keep it for the "install the app" button. */
type InstallEvt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export const install = $state<{ evt: InstallEvt | null }>({ evt: null });
if (typeof window !== 'undefined') addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install.evt = e as InstallEvt; });
