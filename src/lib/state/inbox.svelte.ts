import { supabase } from '../supabase';
import { auth } from './auth.svelte';

export type Channel = 'admin' | 'team' | 'client';
export interface Msg { id: string; workspace_id: string; channel: Channel; client_id: string | null; sender_kind: 'admin' | 'staff' | 'client' | 'system'; sender_user: string | null; sender_name: string; body: string; created_at: string }
/** one conversation: 'team', 'admin' or 'c:<client id>' */
export const threadKey = (m: Pick<Msg, 'channel' | 'client_id'>) => (m.channel === 'client' ? `c:${m.client_id}` : m.channel);

/** The business mailbox (online: messages are not kept offline). Unread = newer than the last time this person opened the conversation on this phone. */
class Inbox {
  msgs = $state.raw<Msg[]>([]);
  error = $state('');
  #seen = $state<Record<string, string>>({});
  #timer: ReturnType<typeof setInterval> | undefined;
  #user = '';
  #seenKey = () => `bnk_seen_${this.#user}`;

  start() {
    const u = auth.session?.user.id ?? '';
    if (u === this.#user && this.#timer) return;
    this.stop(); this.#user = u;
    try { this.#seen = JSON.parse(localStorage.getItem(this.#seenKey()) ?? '{}'); } catch { this.#seen = {}; }
    void this.load();
    this.#timer = setInterval(() => { if (document.visibilityState === 'visible') void this.load(); }, 30_000);
    document.addEventListener('visibilitychange', this.#vis);
  }
  stop() { clearInterval(this.#timer); this.#timer = undefined; document.removeEventListener('visibilitychange', this.#vis); this.msgs = []; }
  #vis = () => { if (document.visibilityState === 'visible') void this.load(); };

  async load() {
    const ws = auth.workspace; if (!ws) return;
    const { data, error } = await supabase.from('messages').select('*').eq('workspace_id', ws.id).order('created_at', { ascending: false }).limit(400);
    if (error) { this.error = error.message; return; }
    this.error = ''; this.msgs = ((data ?? []) as Msg[]).reverse();
  }
  thread(key: string): Msg[] { return this.msgs.filter((m) => threadKey(m) === key); }
  mine(m: Msg) { return m.sender_kind === 'staff' && m.sender_user === this.#user; }
  /** for the business side, a message is "from me" when my business sent it (staff) */
  ours(m: Msg) { return m.sender_kind === 'staff'; }
  unread(key: string): number {
    const since = this.#seen[key] ?? '';
    return this.msgs.filter((m) => threadKey(m) === key && m.created_at > since && !this.mine(m)).length;
  }
  get totalUnread(): number {
    const keys = new Set(this.msgs.map(threadKey));
    let n = 0; for (const k of keys) n += this.unread(k); return n;
  }
  markSeen(key: string) {
    const last = this.thread(key).at(-1)?.created_at; if (!last || this.#seen[key] === last) return;
    this.#seen = { ...this.#seen, [key]: last };
    try { localStorage.setItem(this.#seenKey(), JSON.stringify(this.#seen)); } catch { /* */ }
  }
  async send(channel: Channel, clientId: string | null, body: string) {
    const { error } = await supabase.rpc('msg_send', { p_channel: channel, p_client: clientId, p_body: body.trim() });
    if (error) throw error;
    await this.load();
  }
}
export const inbox = new Inbox();
