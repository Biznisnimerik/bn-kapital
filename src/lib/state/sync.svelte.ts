import { liveQuery, type Subscription } from 'dexie';
import { supabase } from '../supabase';
import type { BnkDB } from '../data/db';
import { flush, pull } from '../data/sync';

class SyncState {
  syncing = $state(false); pending = $state(0); failed = $state(0); offline = $state(false); lastError = $state('');
  #db: BnkDB | null = null; #timer: ReturnType<typeof setInterval> | undefined; #sub: Subscription | undefined; #running = false; #again = false;
  #onOnline = () => this.kick();
  #onVisible = () => { if (document.visibilityState === 'visible') this.kick(); };
  start(db: BnkDB) {
    this.stop(); this.#db = db;
    this.#sub = liveQuery(async () => ({ p: await db.outbox.where('failed').equals(0).count(), f: await db.outbox.where('failed').equals(1).count() }))
      .subscribe((v) => { this.pending = v.p; this.failed = v.f; });
    addEventListener('online', this.#onOnline);
    document.addEventListener('visibilitychange', this.#onVisible);
    // only while the app is on screen: thousands of idle phones must not poll the database
    this.#timer = setInterval(() => { if (document.visibilityState !== 'hidden') this.kick(); }, 60_000);
    this.kick();
  }
  stop() { this.#sub?.unsubscribe(); clearInterval(this.#timer); removeEventListener('online', this.#onOnline); document.removeEventListener('visibilitychange', this.#onVisible); this.#db = null; this.pending = 0; this.failed = 0; }
  kick = () => { void this.run(); };
  async run() {
    const db = this.#db;
    if (!db) return;
    if (this.#running) { this.#again = true; return; }
    this.#running = true; this.syncing = true;
    try {
      const r = await flush(supabase, db);
      this.offline = r.offline;
      if (!r.offline) await pull(supabase, db);
      this.lastError = '';
    } catch (e) { this.lastError = String((e as Error).message ?? e); this.offline = /fetch|network/i.test(this.lastError); }
    finally {
      this.syncing = false; this.#running = false;
      if (this.#again) { this.#again = false; setTimeout(() => void this.run(), 300); }
    }
  }
}
export const sync = new SyncState();
