import type { Session } from '@supabase/supabase-js';
import { supabase, cameForRecovery } from '../supabase';
import { openDb, type BnkDB } from '../data/db';
import type { ModuleCode, PlanRow, Role, Workspace } from '../domain/types';
import { sync } from './sync.svelte';
import { lock } from './lock.svelte';

const INVITE_KEY = 'bnk_invite';
/** ?invite=CODE in the link: kept through sign-up / sign-in */
try {
  const q = new URLSearchParams(location.search).get('invite');
  if (q && /^[A-Za-z0-9-]{6,12}$/.test(q)) { localStorage.setItem(INVITE_KEY, q); history.replaceState(history.state, '', location.pathname + location.hash); }
} catch { /* no storage */ }
export const pendingInvite = (): string | null => { try { return localStorage.getItem(INVITE_KEY); } catch { return null; } };
const clearInvite = () => { try { localStorage.removeItem(INVITE_KEY); } catch { /* */ } };

class Auth {
  session = $state.raw<Session | null>(null);
  workspace = $state.raw<Workspace | null>(null);
  plan = $state.raw<PlanRow | null>(null);
  db = $state.raw<BnkDB | null>(null);
  ready = $state(false);
  needsWorkspace = $state(false);
  /** why creating the business right after sign-up failed (shown on the Onboarding page, which retries) */
  workspaceError = $state<unknown>(null);
  /** signed in through a password-reset link: must choose a new password first */
  recovery = $state(false);
  /** platform admin (Biznis Nimerik): opens the control panel, never the business app (no business needed) */
  isAdmin = $state(false);
  /** an admin who ALSO owns a business switched to that business app */
  businessMode = $state(false);
  /** my role in the business (team members): the server enforces it, the app hides what is not allowed */
  role = $state<Role>('owner');
  /** why joining a team with a code failed (shown on the Onboarding page) */
  inviteError = $state<unknown>(null);
  get isOwner() { return this.role === 'owner'; }
  /** two-step verification is on and this session has not typed the code yet */
  mfaNeeded = $state(false);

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
    if (!s) { sync.stop(); this.mfaNeeded = false; this.role = 'owner'; this.workspace = null; this.plan = null; this.db = null; this.isAdmin = false; this.businessMode = false; return; }
    this.db = openDb(s.user.id);
    // two-step on: nothing loads before the code (the server would show nothing anyway)
    try { this.mfaNeeded = await (await import('../mfa')).needsCode(); } catch { this.mfaNeeded = false; }
    if (this.mfaNeeded) return;
    await this.checkAdmin();
    await this.loadWorkspace(s);
  }
  /** server decides (platform_admins table); remembered on this device so the panel still opens offline */
  async checkAdmin() {
    const db = this.db as BnkDB;
    try {
      const { data, error } = await supabase.rpc('is_platform_admin');
      if (error) throw error;
      this.isAdmin = data === true;
      await db.meta.put({ key: 'isAdmin', value: this.isAdmin });
    } catch { this.isAdmin = (await db.meta.get('isAdmin'))?.value === true; }
  }
  async loadWorkspace(s: Session) {
    const db = this.db as BnkDB;
    try {
      // owner or team member: the server says which business and which role
      const [wid, rr] = await Promise.all([supabase.rpc('my_workspace_id'), supabase.rpc('my_role')]);
      if (wid.error) throw wid.error;
      this.role = (rr.data as Role | null) ?? 'owner';
      await db.meta.put({ key: 'role', value: this.role });
      const { data, error } = wid.data ? await supabase.from('workspaces').select('*').eq('id', wid.data as string).maybeSingle() : { data: null, error: null };
      if (error) throw error;
      if (!data) {
        // invited by a business (link ?invite=CODE): join it before anything else
        const code = pendingInvite();
        if (code) {
          try { await this.joinTeam(code); return; }
          catch (x) { this.inviteError = x; this.needsWorkspace = true; return; }
        }
        if (this.isAdmin) return;                      // an admin account is not a business: straight to the control panel
        const md = s.user.user_metadata ?? {}, biz = (md.business_name as string | undefined)?.trim();
        if (biz) {
          // a failure here is NOT 'offline': show the Onboarding form (pre-filled) with the reason, so the user can retry
          try { await this.createWorkspace(biz, md.phone as string | undefined, md.address as string | undefined); }
          catch (x) { this.workspaceError = x; this.needsWorkspace = true; }
          return;
        }
        this.needsWorkspace = true; return;
      }
      this.workspace = data as Workspace;
      await db.meta.put({ key: 'workspace', value: data });
      const { data: plans } = await supabase.from('plans').select('*');
      const row = (plans as PlanRow[] | null)?.find((p) => p.code === data.plan) ?? null;
      this.plan = row; if (row) await db.meta.put({ key: 'plan', value: row });
    } catch {
      // offline: fall back to the last known workspace
      const [w, p, r] = await Promise.all([db.meta.get('workspace'), db.meta.get('plan'), db.meta.get('role')]);
      this.workspace = (w?.value as Workspace) ?? null; this.plan = (p?.value as PlanRow) ?? null; this.role = (r?.value as Role) ?? 'owner';
      this.needsWorkspace = false;
    }
    if (this.workspace) sync.start(db);
  }
  /** the 6-digit code at sign-in: the session becomes aal2, then the business (or the admin panel) loads */
  async verifyMfa(code: string) {
    await (await import('../mfa')).verifySignIn(code);
    const { data } = await supabase.auth.getSession();
    this.mfaNeeded = false;
    await this.apply(data.session);
  }
  /** join a business with the one-time code its owner shared */
  async joinTeam(code: string) {
    const { error } = await supabase.rpc('team_join', { p_code: code.trim() });
    clearInvite();
    if (error) throw error;
    this.inviteError = null; this.needsWorkspace = false; this.workspaceError = null;
    if (this.session) await this.loadWorkspace(this.session);
  }
  async createWorkspace(name: string, phone?: string, address?: string) {
    const p_phone = phone?.trim() || null, p_address = address?.trim() || null;
    let { error } = await supabase.rpc('create_workspace', { p_business_name: name.trim(), p_phone, p_address });
    // database without the business-profile migration yet: older create_workspace(name) + profile update
    if (error?.code === 'PGRST202') {
      ({ error } = await supabase.rpc('create_workspace', { p_business_name: name.trim() }));
      if (!error && (p_phone || p_address) && this.session)
        await supabase.from('workspaces').update({ phone: p_phone, address: p_address }).eq('owner_id', this.session.user.id);
    }
    if (error) throw error;
    this.workspaceError = null; this.needsWorkspace = false;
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
  /** Business logo (storage path or null). Printed on receipts, PDFs and the client page. */
  async setLogo(path: string | null) {
    const ws = this.workspace; if (!ws) return;
    const { error } = await supabase.from('workspaces').update({ logo_path: path }).eq('id', ws.id);
    if (error) throw error;
    this.workspace = { ...ws, logo_path: path };
    if (this.db) await this.db.meta.put({ key: 'workspace', value: this.workspace });
  }
  /** Google Play rule: ask Biznis Nimerik to delete the account (owner = whole business, member = own access). Online only. */
  async requestDeletion(reason: string): Promise<string> {
    const { data, error } = await supabase.rpc('request_account_deletion', { p_reason: reason.trim() || null });
    if (error) throw error;
    const ws = this.workspace;
    if (ws && this.role === 'owner') { this.workspace = { ...ws, deletion_requested_at: data as string }; if (this.db) await this.db.meta.put({ key: 'workspace', value: this.workspace }); }
    return data as string;
  }
  /** this account's open deletion request (members and accounts without a business have no workspace flag) */
  async myDeletion(): Promise<string | null> {
    const { data, error } = await supabase.rpc('my_deletion_request');
    if (error) throw error;
    return (data as string | null) ?? null;
  }
  async cancelDeletion() {
    const { error } = await supabase.rpc('cancel_account_deletion');
    if (error) throw error;
    const ws = this.workspace;
    if (ws) { this.workspace = { ...ws, deletion_requested_at: null }; if (this.db) await this.db.meta.put({ key: 'workspace', value: this.workspace }); }
  }
  /** Module menu: the server checks the plan limit (Basic = 1 module) and refuses modules that do not exist yet. */
  async setModules(modules: ModuleCode[]) {
    const { data, error } = await supabase.rpc('set_modules', { p_modules: modules });
    if (error) throw error;
    this.workspace = data as Workspace;
    if (this.db) await this.db.meta.put({ key: 'workspace', value: this.workspace });
  }
  async signOut() {
    this.recovery = false; this.businessMode = false;
    try { await (await import('../push')).disablePush(); } catch { /* offline: the server drops dead endpoints itself */ }
    await supabase.auth.signOut();
  }
}
export const auth = new Auth();
