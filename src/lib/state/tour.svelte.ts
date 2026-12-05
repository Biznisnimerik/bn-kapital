import { auth } from './auth.svelte';
import { supabase } from '../supabase';

/** Navigation guide for new accounts: offered once (the person accepts or declines), restartable from Settings. */
const NEW_ACCOUNT_DAYS = 14;
const key = (uid: string) => `bnk-tour:${uid}`;
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

class Tour {
  /** the "do you want a guide?" card */
  offer = $state(false);
  /** the guide itself is running */
  active = $state(false);
  #checked = '';

  /** called once the business app is shown: offer the guide to an account created in the last days that never answered */
  maybeOffer() {
    const u = auth.session?.user;
    if (!u || this.#checked === u.id || auth.isAdmin) return;
    this.#checked = u.id;
    if (get(key(u.id)) || u.user_metadata?.bnk_tour) return;
    const age = Date.now() - new Date(u.created_at).getTime();
    if (!(age >= 0 && age < NEW_ACCOUNT_DAYS * 864e5)) { set(key(u.id), 'old'); return; }
    this.offer = true;
  }
  #remember(v: 'done' | 'skip') {
    const u = auth.session?.user; if (!u) return;
    set(key(u.id), v);
    // remembered on the account too, so another phone does not ask again (best effort, works offline without it)
    if (navigator.onLine) void supabase.auth.updateUser({ data: { bnk_tour: v } }).catch(() => {});
  }
  accept() { this.offer = false; this.active = true; }
  decline() { this.offer = false; this.#remember('skip'); }
  finish() { this.active = false; this.#remember('done'); }
  /** from Settings */
  start() { this.offer = false; this.active = true; }
}
export const tour = new Tour();
