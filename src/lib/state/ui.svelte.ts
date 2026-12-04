import { dicts, type Key, type Lang } from '../i18n';
export type Theme = 'auto' | 'light' | 'dark';
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
const guessLang = (): Lang => { const s = read('bnk-lang'); if (s === 'ht' || s === 'fr' || s === 'en') return s; const n = navigator.language.slice(0, 2); return n === 'fr' || n === 'en' ? n : 'ht'; };

class UI {
  lang = $state<Lang>(guessLang());
  theme = $state<Theme>((read('bnk-theme') as Theme) || 'auto');
  online = $state(navigator.onLine);
  message = $state('');
  /** client_ref (or id) of the transaction whose receipt is open */
  receiptRef = $state<string | null>(null);
  /** a cycle just ended (business side): thank-you + optional survey, see Celebrate.svelte */
  celebration = $state<{ trigger: 'tikane_closed' | 'sabotay_closed' | 'loan_paid' | 'goal_reached'; ref: string; name: string } | null>(null);
  celebrate(trigger: 'tikane_closed' | 'sabotay_closed' | 'loan_paid' | 'goal_reached', ref: string, name = '') { this.celebration = { trigger, ref, name }; }
  #timer: ReturnType<typeof setTimeout> | undefined;
  constructor() {
    addEventListener('online', () => (this.online = true));
    addEventListener('offline', () => (this.online = false));
  }
  setLang(l: Lang) { this.lang = l; write('bnk-lang', l); document.documentElement.lang = l; }
  setTheme(t: Theme) { this.theme = t; write('bnk-theme', t); this.applyTheme(); }
  applyTheme() {
    const r = document.documentElement;
    r.setAttribute('data-theme-switching', '');
    if (this.theme === 'auto') r.removeAttribute('data-theme'); else r.dataset.theme = this.theme;
    void r.offsetHeight;
    requestAnimationFrame(() => r.removeAttribute('data-theme-switching'));
  }
  say(msg: string) { this.message = msg; clearTimeout(this.#timer); this.#timer = setTimeout(() => (this.message = ''), 2800); }
}
export const ui = new UI();
export function t(k: Key, vars?: Record<string, string | number>): string {
  let s = dicts[ui.lang][k];
  if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, String(b));
  return s;
}
export const locale = () => (ui.lang === 'ht' ? 'en' : ui.lang);
/** Error -> message in the user's language. Works for RepoError (code), Supabase/Postgres errors (message = rule code) and network errors. */
export function errText(e: unknown): string {
  const o = (e ?? {}) as { code?: unknown; message?: unknown };
  const msg = String(o.message ?? '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return t('needs_online');
  for (const c of [o.code, msg, msg.split(':')[0]]) {
    const k = `e_${String(c ?? '').trim()}` as Key;
    if (c && k in dicts.ht) return t(k);
  }
  // unknown error: keep the message short but show its code, so support can tell what really happened
  const ref = String(o.code ?? '').trim() || msg.replace(/\s+/g, ' ').trim().slice(0, 60);
  return ref ? `${t('e_generic')} (${ref})` : t('e_generic');
}
