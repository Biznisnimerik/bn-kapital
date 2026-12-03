/**
 * DEV ONLY (`npm run dev`, then open /?demo): signed-in demo with sample (fictional) data, to review every screen
 * without a real account and to record the promo video. Never bundled in production: main.ts imports it behind import.meta.env.DEV.
 * Add &lang=fr (or en) to open the demo in another language.
 */
import { auth } from '../lib/state/auth.svelte';
import { lock } from '../lib/state/lock.svelte';
import { ui } from '../lib/state/ui.svelte';
import { BnkDB } from '../lib/data/db';
import { haitiToday, addPeriod } from '../lib/domain/dates';
import { addClient, addHands, addMember, createGroup, createSession, recordContribution, recordDeposit, recordPayout, recordWithdrawal, type Ctx } from '../lib/data/repo';

const DAY = 864e5;

export async function startDemo(): Promise<void> {
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang === 'fr' || lang === 'en' || lang === 'ht') ui.setLang(lang);
  const db = new BnkDB(`bnk-demo-${Date.now()}`);
  const real = Date.now();
  let clock = real - 34 * DAY;                         // the demo "lives" the last 34 days
  const at = (daysAgo: number, hour = 10) => { clock = real - daysAgo * DAY + (hour - 12) * 36e5; };
  const ctx: Ctx = { db, workspaceId: 'demo', userId: 'demo', writable: () => true, isOnline: () => true, offlineAllowed: true, kick: () => {}, now: () => clock };
  const today = haitiToday(real), ago = (d: number) => addPeriod(today, -d, 'daily');

  const people = [];
  const list: [string, string, string][] = [
    ['Rose-Merline Pierre-Louis', '+509 3712 4580', 'Delmas 33'], ['Jean Baptiste', '+509 4890 2214', 'Pétion-Ville'],
    ['Marie Ange Dorvil', '+509 3645 7731', 'Carrefour Feuilles'], ['Wilner Joseph', '+509 3198 6642', 'Tabarre 36'],
    ['Nadège Alexis', '+509 4421 0957', 'Bois-Verna'], ['Frantz Saint-Fleur', '+509 3355 8820', 'Delmas 75'],
    ['Guerline Mompoint', '+509 3780 1146', 'Turgeau'], ['Stanley Théodore', '+509 4602 3398', 'Canapé-Vert'],
    ['Judith Célestin', '+509 3917 5503', 'Pacot'], ['Ricardo Augustin', '+509 3266 4471', 'Martissant'],
  ];
  for (const [name, phone, address] of list) people.push(await addClient(ctx, { name, phone, address }));

  // History: one closed Ti Kanè per past month, the business grows every month (members 3 -> 7)
  const months = ['Jiyè', 'Out', 'Septanm', 'Oktòb', 'Novanm'];
  for (let m = 5; m >= 1; m--) {
    const startAgo = 30 * m + 28, n = 8 - m, base = 15000 + (5 - m) * 5000;
    at(startAgo, 8);
    const hs = await createSession(ctx, { name: `Kanè ${months[5 - m]}`, kind: 'fixed', base_cents: base, currency: 'HTG', deposits_target: 20, frequency: 'daily', frequency_days: null, start_date: ago(startAgo), end_date: ago(startAgo - 24), withdrawal_policy: 'completed', withdrawal_date: null, rules: '', fee_kind: 'deposits', fee_value: 1 });
    const mem = people.slice(m - 1, m - 1 + n);
    for (const p of mem) await addMember(ctx, hs.id, p.id);
    for (let d = 0; d < 20; d++) for (const [i, p] of mem.entries()) { at(startAgo - d, 8 + i); await recordDeposit(ctx, hs.id, p.id); }
    for (const [i, p] of mem.entries()) { at(startAgo - 22, 9 + i); await recordWithdrawal(ctx, hs.id, p.id, base * 19); }
  }

  // Ti Kanè 1: fixed 250 HTG / day, started 30 days ago
  at(24, 8);
  const s1 = await createSession(ctx, { name: 'Kanè Desanm', kind: 'fixed', base_cents: 25000, currency: 'HTG', deposits_target: 31, frequency: 'daily', frequency_days: null, start_date: ago(24), end_date: null, withdrawal_policy: 'completed', withdrawal_date: null, rules: 'Depo chak jou anvan 6è aswè.\nPremye depo a se frè òganizatè a.', fee_kind: 'deposits', fee_value: 1 });
  const s1m = people.slice(0, 7);
  for (const p of s1m) await addMember(ctx, s1.id, p.id);
  for (let d = 24; d >= 0; d--) for (const [i, p] of s1m.entries()) {
    if (i === 6 && d < 3) continue;                       // one member is a little late
    at(d, 8 + i); await recordDeposit(ctx, s1.id, p.id);
  }
  // Ti Kanè 2: increasing (100, 200, 300 …) weekly
  at(28, 9);
  const s2 = await createSession(ctx, { name: 'Kanè Lekòl Septanm', kind: 'increasing', base_cents: 50000, currency: 'HTG', deposits_target: 20, frequency: 'weekly', frequency_days: null, start_date: ago(28), end_date: null, withdrawal_policy: 'any', withdrawal_date: null, rules: 'Chak lendi.', fee_kind: 'percent', fee_value: 300 });
  for (const p of people.slice(3, 9)) { await addMember(ctx, s2.id, p.id); for (let w = 4; w >= 0; w--) { at(w * 7, 11); await recordDeposit(ctx, s2.id, p.id); } }
  at(1, 15); await recordWithdrawal(ctx, s2.id, people[4].id, 300000);
  at(0, 16); await recordWithdrawal(ctx, s2.id, people[7].id, 150000);

  // Sabotay 1: 1 000 HTG / hand / week, 6 hands, 4 rounds paid
  at(29, 10);
  const g = await createGroup(ctx, { name: 'Sòl Machann Mache', amount_cents: 100000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: ago(28), end_date: null, rules: 'Chak samdi.\nPot la peye dimanch maten.', fee_kind: 'percent', fee_value: 500 });
  for (const p of people.slice(1, 7)) await addHands(ctx, g.id, p.id, 1);
  const hs = await db.hands.where('group_id').equals(g.id).sortBy('position');
  for (let r = 0; r < 4; r++) { for (const [i, h] of hs.entries()) { at(28 - r * 7, 9 + i); await recordContribution(ctx, g.id, h.id); } at(27 - r * 7, 9); await recordPayout(ctx, g.id); }
  for (const h of hs.slice(0, 4)) { at(0, 9); await recordContribution(ctx, g.id, h.id); }
  // Sabotay 2: USD, monthly
  at(25, 10);
  const g2 = await createGroup(ctx, { name: 'Sòl Diaspora', amount_cents: 10000, currency: 'USD', frequency: 'monthly', frequency_days: null, start_date: ago(25), end_date: null, rules: '', fee_kind: 'none', fee_value: 0 });
  for (const p of people.slice(5, 10)) await addHands(ctx, g2.id, p.id, 1);
  for (const h of await db.hands.where('group_id').equals(g2.id).sortBy('position')) { at(24, 14); await recordContribution(ctx, g2.id, h.id); }
  at(23, 10); await recordPayout(ctx, g2.id);

  clock = real;
  // server-style receipt numbers + verification codes (so every receipt shows its QR code)
  const all = await db.transactions.orderBy('occurred_at').toArray();
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (const [i, tx] of all.entries()) {
    let code = ''; for (let k = 0; k < 8; k++) code += A[(i * 7 + k * 13 + k * k * 5) % A.length];
    await db.transactions.update(tx.id, { sync: 'synced', receipt_no: `KMS-${String(i + 1).padStart(6, '0')}`, verify_code: code });
  }
  await db.outbox.clear();

  auth.init = async () => {
    auth.db = db;
    auth.session = { user: { id: 'demo' } } as never;
    auth.workspace = { id: 'demo', owner_id: 'demo', business_name: 'Kay Maryz Sèvis', phone: '+509 3700 1234', address: 'Delmas 33, Pòtoprens', plan: 'plus', trial_ends_at: new Date().toISOString(), plan_expires_at: new Date(Date.now() + 40 * DAY).toISOString(), receipt_seq: 0, created_at: '' };
    auth.plan = { code: 'plus', name: 'Plus', price_htg: 500, max_tikane_month: 5, max_sabotay_month: 5, offline_enabled: true, participant_links: true };
    lock.attach('demo');
    auth.ready = true;
  };
}
