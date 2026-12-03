/**
 * DEV ONLY (`npm run dev`, then open /?demo=admin): the admin control panel filled with fictional data,
 * to review every screen without touching the real database. Never bundled in production (main.ts imports it behind import.meta.env.DEV).
 */
import { auth } from '../lib/state/auth.svelte';
import { lock } from '../lib/state/lock.svelte';
import { supabase } from '../lib/supabase';
import { ui } from '../lib/state/ui.svelte';

const DAY = 864e5, now = Date.now();
const iso = (daysFromNow: number) => new Date(now + daysFromNow * DAY).toISOString();
const NAMES = ['Kay Maryz Sèvis', 'Lakay Jean Kredi', 'Boutik Okap', 'Sòl Machann Kwabosal', 'Ti Kanè Delmas 33', 'Fanmi Pierre-Louis', 'Biznis Jakmèl', 'Mache Petyonvil', 'Kès Popilè Gonayiv', 'Sabotay Lavil Okay', 'Ti Kredi Pòdpè', 'Kanè Lekòl Sen Mak'];
const plans = ['plus', 'basic', 'basic', 'free', 'basic', 'free', 'plus', 'free', 'basic', 'free', 'free', 'basic'] as const;
const ws = NAMES.map((n, i) => ({
  id: `0000000${i}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`, business_name: n, phone: `+509 37${String(10 + i)} ${String(1000 + i * 37)}`, address: ['Delmas 33', 'Okap', 'Jakmèl', 'Gonayiv'][i % 4],
  owner_email: `biznis${i + 1}@example.com`, plan: plans[i], trial_ends_at: iso(i % 3 === 0 ? -4 : 2 + i), plan_expires_at: plans[i] === 'free' ? null : iso([25, 4, 60, 0, -3, 0, 12, 0, 90, 0, 0, 6][i]),
  suspended: i === 10, admin_message: i === 4 ? 'Abònman ou fini. Peye pou pa pèdi aksè.' : null, created_at: iso(-200 + i * 15), clients: 40 - i * 3, transactions: 1900 - i * 150,
  last_activity: iso(-(i % 5) * 0.7), paid_htg: plans[i] === 'free' ? 0 : 500 * (12 - i), total_count: NAMES.length
}));
const months = Array.from({ length: 12 }, (_, k) => {
  const d = new Date(); d.setDate(15); d.setMonth(d.getMonth() - 11 + k);
  return { month: d.toISOString().slice(0, 7) + '-01', signups: [3, 5, 4, 8, 11, 9, 14, 18, 16, 22, 27, 12][k], revenue_htg: [0, 250, 750, 1250, 2500, 3000, 4250, 6000, 7500, 9250, 12500, 8000][k], transactions: [40, 120, 300, 650, 900, 1400, 2100, 2900, 3600, 4800, 6100, 3300][k] };
});
const days = Array.from({ length: 30 }, (_, k) => ({ day: new Date(now - (29 - k) * DAY).toISOString().slice(0, 10), transactions: 120 + Math.round(60 * Math.sin(k / 3) + k * 4), active: 18 + (k % 7), signups: k % 4 === 0 ? 1 : 0 }));
const pays = [
  { id: 'p1', workspace_id: ws[2].id, business_name: ws[2].business_name, owner_email: ws[2].owner_email, plan: 'basic', months: 3, amount_htg: 750, method: 'moncash', sender_phone: '509 3712 4580', transaction_ref: 'MC2412A8F7', proof_path: 'x/p1.jpg', status: 'pending', admin_note: null, created_at: iso(-0.2), reviewed_at: null, reviewer_email: null },
  { id: 'p2', workspace_id: ws[6].id, business_name: ws[6].business_name, owner_email: ws[6].owner_email, plan: 'plus', months: 1, amount_htg: 500, method: 'natcash', sender_phone: '509 4890 2214', transaction_ref: 'NC77810342', proof_path: 'x/p2.jpg', status: 'pending', admin_note: null, created_at: iso(-1.1), reviewed_at: null, reviewer_email: null },
  { id: 'p3', workspace_id: ws[0].id, business_name: ws[0].business_name, owner_email: ws[0].owner_email, plan: 'plus', months: 6, amount_htg: 3000, method: 'moncash', sender_phone: '509 3645 7731', transaction_ref: 'MC2411Z001', proof_path: 'x/p3.jpg', status: 'approved', admin_note: null, created_at: iso(-12), reviewed_at: iso(-11.8), reviewer_email: 'biznimerik@gmail.com' },
  { id: 'p4', workspace_id: ws[8].id, business_name: ws[8].business_name, owner_email: ws[8].owner_email, plan: 'basic', months: 1, amount_htg: 250, method: 'moncash', sender_phone: '509 3198 6642', transaction_ref: 'MC0000BAD1', proof_path: 'x/p4.jpg', status: 'rejected', admin_note: 'ID sa a pa nan istorik MonCash la.', created_at: iso(-20), reviewed_at: iso(-19), reviewer_email: 'biznimerik@gmail.com' }
];
const stats = {
  generated_at: iso(0), businesses: 142, by_plan: { free: 61, basic: 58, plus: 23 }, active_paid: 74, grace: 3, expired_paid: 4, expiring_7d: 6, trial_running: 38, trial_ending_3d: 5, trial_over: 23,
  suspended: 1, new_this_month: 12, new_last_month: 27, ever_paid: 85, active_7d: 64, active_30d: 97, clients: 3184, tikane: 412, sabotay: 233, transactions: 30690, tx_this_month: 3300, tx_last_month: 6100,
  volume: { HTG: 1843250000, USD: 1240000 }, volume_month: { HTG: 204500000, USD: 98000 }, fees: { HTG: 51210000, USD: 31000 }, pending_payments: 2, pending_htg: 1250,
  revenue_month_htg: 8000, revenue_last_month_htg: 12500, revenue_total_htg: 55500, active_methods: 1, months, days,
  top: ws.slice(0, 8).map((w) => ({ id: w.id, name: w.business_name, plan: w.plan, transactions: Math.round(w.transactions / 4) }))
};
const settings = { id: true, announcement: 'Antretyen sistèm nan dimanch 6è a 7è maten. App la ap kontinye mache san entènèt.', announcement_level: 'info', trial_days: 15, signups_open: true, support_phone: '+509 3700 0000', support_whatsapp: '50937000000', support_email: 'biznimerik@gmail.com', updated_at: iso(-2) };
const planRows = [
  { code: 'free', name: 'Free', price_htg: 0, max_tikane_month: 1, max_sabotay_month: 1, offline_enabled: false, participant_links: false },
  { code: 'basic', name: 'Basic', price_htg: 250, max_tikane_month: 3, max_sabotay_month: 3, offline_enabled: true, participant_links: true },
  { code: 'plus', name: 'Plus', price_htg: 500, max_tikane_month: 5, max_sabotay_month: 5, offline_enabled: true, participant_links: true }];
const methods = [
  { code: 'moncash', label: 'MonCash', account_number: '509 3700 0000', account_name: 'Biznis Nimerik', instructions: 'Mete non biznis ou nan nòt transfè a.', active: true },
  { code: 'natcash', label: 'NatCash', account_number: '', account_name: '', instructions: '', active: false }];
const audit = [
  { at: iso(-0.1), actor_email: 'biznimerik@gmail.com', action: 'UPDATE', entity: 'workspaces', entity_id: ws[4].id, business_name: ws[4].business_name, old_data: { admin_message: null }, new_data: { admin_message: 'Abònman ou fini. Peye pou pa pèdi aksè.' } },
  { at: iso(-2), actor_email: 'biznimerik@gmail.com', action: 'SETTINGS', entity: 'app_settings', entity_id: null, business_name: null, old_data: { trial_days: 30 }, new_data: { trial_days: 15 } },
  { at: iso(-11.8), actor_email: 'biznimerik@gmail.com', action: 'UPDATE', entity: 'workspaces', entity_id: ws[0].id, business_name: ws[0].business_name, old_data: { plan: 'basic', plan_expires_at: iso(5) }, new_data: { plan: 'plus', plan_expires_at: iso(25) } },
  { at: iso(-15), actor_email: 'biznimerik@gmail.com', action: 'PLAN', entity: 'plans', entity_id: null, business_name: null, old_data: { code: 'plus', price_htg: 450 }, new_data: { code: 'plus', price_htg: 500 } }];

const RPC: Record<string, (args: Record<string, unknown>) => unknown> = {
  is_platform_admin: () => true,
  admin_stats: () => stats,
  admin_payments: (x) => pays.filter((p) => x.p_status === 'all' || p.status === x.p_status),
  admin_workspaces: (x) => ws.filter((w) => !x.p_search || w.business_name.toLowerCase().includes(String(x.p_search).toLowerCase())),
  admin_workspace_detail: (x) => {
    const w = ws.find((y) => y.id === x.p_ws) ?? ws[0];
    return { workspace: w, owner_email: w.owner_email, last_sign_in_at: iso(-0.3), note: 'Rele l lendi pou peman an.', clients: w.clients, tikane: 6, sabotay: 3, transactions: w.transactions, tx_30d: 410,
      last_activity: w.last_activity, volume: { HTG: 18450000, USD: 52000 }, fees: { HTG: 512000 }, payments: pays.filter((p) => p.workspace_id === w.id),
      history: [{ at: iso(-11.8), action: 'UPDATE', entity: 'workspaces', actor: 'biznimerik@gmail.com', old: { plan: 'basic' }, new: { plan: 'plus' } }] };
  },
  admin_audit: () => audit,
  admin_list_admins: () => [{ user_id: 'demo-admin', email: 'biznimerik@gmail.com' }, { user_id: 'x2', email: 'sipo@biznimerik.com' }]
};

export async function startAdminDemo(): Promise<void> {
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang === 'fr' || lang === 'en' || lang === 'ht') ui.setLang(lang);
  const sb = supabase as unknown as Record<string, unknown>;
  sb.rpc = (fn: string, args: Record<string, unknown> = {}) => Promise.resolve(fn in RPC ? { data: RPC[fn](args), error: null } : { data: null, error: null });
  const table: Record<string, unknown[]> = { app_settings: [settings], plans: planRows, payment_methods: methods };
  sb.from = (t: string) => {
    const rows = table[t] ?? [];
    const q = { select: () => q, order: () => q, eq: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok) };
    return q;
  };
  const storage = supabase.storage as unknown as Record<string, unknown>;
  storage.from = () => ({ createSignedUrl: () => Promise.resolve({ data: { signedUrl: '/splash-logo.png' }, error: null }) });
  auth.init = async () => {
    auth.session = { user: { id: 'demo-admin', email: 'biznimerik@gmail.com' } } as never;
    auth.isAdmin = true;
    lock.attach('demo-admin');
    auth.ready = true;
  };
}
