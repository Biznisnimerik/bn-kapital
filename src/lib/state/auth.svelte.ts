import type { Session } from '@supabase/supabase-js';
import { supabase, cameForRecovery } from '../supabase';
import { openDb, type BnkDB } from '../data/db';
import type { PlanRow, Workspace } from '../domain/types';
import { sync } from './sync.svelte';
import { lock } from './lock.svelte';

class Auth {
  session = $state.raw<Session | null>(null);
  workspace = $state.raw<Workspace | null>(null);
  plan = $state.raw<PlanRow | null>(null);
  db = $state.raw<BnkDB | null>(null);
  ready = $state(false);
  needsWorkspace = $state(false);
  /** signed in through a password-reset link: must choose a new password first */
  recovery = $state(false);

  async init() {
    const { data } = await supabase.auth.getSession(); // waits until supabase-js has exchanged ?code=
    // recovery only when the one-time code really produced a session (a bare ?recovery=1 does nothing)
    this.recovery = cameForRecovery && !!data.session;
    if (cameForRecovery) history.replaceState(history.state, '', location.pathname + location.hash);
    await this.apply(data.session);
    this.ready = true;
    supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'PASSWORD_RECOVERY') this.recovery = true; if (s?.user.id !== this.session?.user.id) void this.apply(s); else this.session = s; });
  }
  async apply(s: Session | null) {
    this.session = s; this.needsWorkspace = false;
    lock.attach(s?.user.id ?? null);
    if (!s) { sync.stop(); this.workspace = null; this.plan = null; this.db = null; return; }
    this.db = openDb(s.user.id);
    await this.loadWorkspace(s);
  }
  async loadWorkspace(s: Session) {
    const db = this.db as BnkDB;
    try {
      const { data, error } = await supabase.from('workspaces').select('*').eq('owner_id', s.user.id).maybeSingle();
      if (error) throw error;
      if (!data) {
        const md = s.user.user_metadata ?? {}, biz = (md.business_name as string | undefined)?.trim();
        if (biz) { await this.createWorkspace(biz, md.phone as string | undefined, md.address as string | undefined); return; }
        this.needsWorkspace = true; return;
      }
      this.workspace = data as Workspace;
      await db.meta.put({ key: 'workspace', value: data });
      const { data: plans } = await supabase.from('plans').select('*');
      const row = (plans as PlanRow[] | null)?.find((p) => p.code === data.plan) ?? null;
      this.plan = row; if (row) await db.meta.put({ key: 'plan', value: row });
    } catch {
      // offline: fall back to the last known workspace
      const [w, p] = await Promise.all([db.meta.get('workspace'), db.meta.get('plan')]);
      this.workspace = (w?.value as Workspace) ?? null; this.plan = (p?.value as PlanRow) ?? null;
      this.needsWorkspace = false;
    }
    if (this.workspace) sync.start(db);
  }
  async createWorkspace(name: string, phone?: string, address?: string) {
    const { error } = await supabase.rpc('create_workspace', { p_business_name: name.trim(), p_phone: phone?.trim() || null, p_address: address?.trim() || null });
    if (error) throw error;
    if (this.session) await this.loadWorkspace(this.session);
  }
  async signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }
  /** returns true when the account is created AND signed in; false when e-mail confirmation is required */
  async signUp(email: string, password: string, business: string, phone = '', address = ''): Promise<boolean> {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { business_name: business.trim(), phone: phone.trim(), address: address.trim() } } });
    if (error) throw error;
    return !!data.session;
  }
  /** Google OAuth (PKCE): the browser leaves for Google, then comes back to this page with ?code=... which supabase-js exchanges for a session. */
  async signInWithGoogle() {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
    if (error) throw error;
  }
  /** Always answers the same way (never reveals whether an account exists). */
  async requestPasswordReset(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/?recovery=1` });
    if (error && /rate|too many/i.test(error.message)) throw error;
  }
  async setNewPassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    this.recovery = false;
  }
  /** Business card on receipts: name, phone, location. Online only (the server checks the owner). */
  async updateProfile(p: { business_name: string; phone: string; address: string }) {
    const ws = this.workspace; if (!ws) return;
    const row = { business_name: p.business_name.trim(), phone: p.phone.trim() || null, address: p.address.trim() || null };
    const { error } = await supabase.from('workspaces').update(row).eq('id', ws.id);
    if (error) throw error;
    this.workspace = { ...ws, ...row };
    if (this.db) await this.db.meta.put({ key: 'workspace', value: this.workspace });
  }
  async signOut() { this.recovery = false; await supabase.auth.signOut(); }
}
export const auth = new Auth();
