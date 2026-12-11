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
import { addSolMember, contribute, createFund } from '../lib/data/solidarity';
import { schedule, type Loan } from '../lib/domain/loans';
import type { Client } from '../lib/domain/types';

const DAY = 864e5;

export async function startDemo(): Promise<void> {
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang === 'fr' || lang === 'en' || lang === 'ht') ui.setLang(lang);
  // each start builds a fresh demo database: drop the ones left by earlier reloads (they slowed the browser down)
  try { for (const d of await indexedDB.databases()) if (d.name?.startsWith('bnk-demo-')) indexedDB.deleteDatabase(d.name); } catch { /* not supported */ }
  const db = new BnkDB(`bnk-demo-${Date.now()}`);
  const real = Date.now();
  let clock = real - 34 * DAY;                         // the demo "lives" the last 34 days
  const at = (daysAgo: number, hour = 10) => { clock = real - daysAgo * DAY + (hour - 12) * 36e5; };
  const ctx: Ctx = { db, workspaceId: 'demo', userId: 'demo', writable: () => true, isOnline: () => true, offlineAllowed: true, kick: () => {}, now: () => clock };
  const today = haitiToday(real), ago = (d: number) => addPeriod(today, -d, 'daily');

  const people: Client[] = [];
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

  // Kès Solidarite: 500 HTG / month, 8 members, a committee of 3, one help paid (death), one waiting for the committee
  at(33, 9);
  const fund = await createFund(ctx, { name: 'Kès Solidarite Lakou a', currency: 'HTG', contribution_cents: 50000, frequency: 'monthly', frequency_days: null, start_date: ago(33), end_date: null,
    waiting_days: 0, approvals_required: 2, max_aid_cents: 500000, events: ['deces', 'maladi', 'aksidan', 'dife', 'katastwof'], rules: 'Kotizasyon chak premye semèn nan mwa a.\nAsistans lanmò: jiska 5 000 HTG.' });
  const roles = ['president', 'treasurer', 'secretary'] as const;
  const fm = [];
  for (const [i, p] of people.slice(0, 8).entries()) fm.push(await addSolMember(ctx, fund.id, p.id, roles[i] ?? 'member'));
  for (const [i, m] of fm.entries()) { at(32, 9 + i); await contribute(ctx, fund.id, m.id); }
  for (const [i, m] of fm.slice(0, 6).entries()) { at(2, 9 + i); await contribute(ctx, fund.id, m.id); }
  const iso = (d: number) => new Date(real - d * DAY).toISOString();
  at(10, 15);
  await db.transactions.put({ id: 'demo-aid1', workspace_id: 'demo', client_id: fm[5].client_id, type: 'sol_aid', currency: 'HTG', amount_cents: 300000, effect_cents: -300000, fee_cents: 0, session_id: null, group_id: null, hand_id: null, cycle: null,
    reverses_id: null, fund_id: fund.id, sol_request_id: 'demo-r1', note: null, occurred_at: new Date(clock).toISOString(), created_at: new Date(clock).toISOString(), client_ref: 'demo-aid1', receipt_no: 'x', verify_code: null, balance_after_cents: 100000, progress_done: null, progress_total: null, sync: 'synced' });
  const r1 = { id: 'demo-r1', workspace_id: 'demo', fund_id: fund.id, member_id: fm[5].id, client_id: fm[5].client_id, event: 'deces' as const, event_date: ago(12), description: 'Lanmò manman l nan Jakmèl', amount_requested_cents: 300000,
    proof_note: 'Akt desè', status: 'paid' as const, verified_at: iso(11), verify_note: 'Akt desè Leta Sivil wè pa Prezidan', amount_approved_cents: 300000, decided_at: iso(10), decision_note: null, paid_tx_id: 'demo-aid1', created_at: iso(11) };
  const r2 = { ...r1, id: 'demo-r2', member_id: fm[6].id, client_id: fm[6].client_id, event: 'maladi' as const, event_date: ago(3), description: 'Operasyon nan lopital OFATMA', amount_requested_cents: 150000,
    proof_note: 'Papye lopital', status: 'verified' as const, verify_note: 'Papye lopital + resi famasi wè pa Trezorye', amount_approved_cents: null, decided_at: null, paid_tx_id: null, created_at: iso(2), verified_at: iso(1) };
  await db.solRequests.bulkPut([r1, r2]);
  await db.solVotes.bulkPut([
    { id: 'demo-v1', workspace_id: 'demo', request_id: 'demo-r1', member_id: fm[0].id, approve: true, note: null, created_at: iso(10) },
    { id: 'demo-v2', workspace_id: 'demo', request_id: 'demo-r1', member_id: fm[1].id, approve: true, note: null, created_at: iso(10) },
    { id: 'demo-v3', workspace_id: 'demo', request_id: 'demo-r2', member_id: fm[0].id, approve: true, note: null, created_at: iso(1) }]);

  // Mikwo-kredi (in production the server builds the schedule; here the same function is used locally)
  const mkLoan = async (id: string, who: number, principal: number, rate: number, n: number, firstDueAgo: number, paidInst: number, extra: Partial<Loan> = {}) => {
    const l: Loan = { id, workspace_id: 'demo', client_id: people[who].id, guarantor_client_id: null, group_name: null, currency: 'HTG', principal_cents: principal, fee_cents: Math.round(principal * 0.02),
      rate_bp: rate, method: 'declining', frequency: 'monthly', installments: n, first_due: ago(firstDueAgo), grace_days: 3, late_fee_cents: 25000, purpose: 'Machandiz pou boutik la', capacity_cents: null,
      status: 'active', closed_at: null, close_note: null, created_at: new Date(real - (firstDueAgo + 30) * DAY).toISOString(), ...extra };
    const rows = schedule(l).map((x) => ({ ...x, id: `${id}-${x.n}`, workspace_id: 'demo' }));
    await db.loans.put(l); await db.installments.bulkPut(rows);
    await db.transactions.put({ id: `${id}-out`, workspace_id: 'demo', client_id: l.client_id, type: 'loan_out', currency: 'HTG', amount_cents: principal, effect_cents: -(principal - l.fee_cents), fee_cents: l.fee_cents,
      session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, loan_id: id, note: null, occurred_at: l.created_at, created_at: l.created_at, client_ref: null, receipt_no: 'x', verify_code: null,
      balance_after_cents: rows.reduce((a, x) => a + x.principal_cents + x.interest_cents, 0), progress_done: 0, progress_total: n, sync: 'synced' });
    let left = rows.reduce((a, x) => a + x.principal_cents + x.interest_cents, 0);
    for (const x of rows.slice(0, paidInst)) {
      const amt = x.principal_cents + x.interest_cents; left -= amt;
      const at2 = new Date(Date.parse(x.due_date + 'T15:00:00Z')).toISOString();
      await db.transactions.put({ id: `${id}-p${x.n}`, workspace_id: 'demo', client_id: l.client_id, type: 'loan_in', currency: 'HTG', amount_cents: amt, effect_cents: amt, fee_cents: 0, session_id: null, group_id: null,
        hand_id: null, cycle: null, reverses_id: null, loan_id: id, loan_principal_cents: x.principal_cents, loan_interest_cents: x.interest_cents, loan_penalty_cents: 0, note: null, occurred_at: at2, created_at: at2,
        client_ref: null, receipt_no: 'x', verify_code: null, balance_after_cents: left, progress_done: x.n, progress_total: n, sync: 'synced' });
    }
  };
  await mkLoan('demo-l1', 2, 2000000, 300, 6, 60, 3);                                     // 20 000 HTG, on time
  await mkLoan('demo-l2', 3, 1000000, 350, 6, 75, 1);                                     // 10 000 HTG, 2 installments late
  // Epay: two savings accounts with a few months of history and last month's interest
  const mkSav = async (id: string, no: string, who: number, rate: number, moves: [number, number][]) => {
    await db.savAccounts.put({ id, workspace_id: 'demo', client_id: people[who].id, account_no: no, currency: 'HTG', rate_bp: rate, min_interest_cents: 100000, status: 'active', note: 'Epay pou lekòl timoun yo', opened_at: new Date(real - 70 * DAY).toISOString(), closed_at: null, created_at: new Date(real - 70 * DAY).toISOString() });
    let b = 0;
    for (const [k, [daysAgo, amt]] of moves.entries()) { b += amt; const at3 = new Date(real - daysAgo * DAY).toISOString();
      await db.transactions.put({ id: `${id}-${k}`, workspace_id: 'demo', client_id: people[who].id, type: amt > 0 ? 'sav_in' : 'sav_out', currency: 'HTG', amount_cents: Math.abs(amt), effect_cents: amt, fee_cents: 0, session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, sav_account_id: id, note: null, occurred_at: at3, created_at: at3, client_ref: null, receipt_no: 'x', verify_code: null, balance_after_cents: b, progress_done: null, progress_total: null, sync: 'synced' }); }
  };
  await mkSav('demo-s1', 'EP-000001', 0, 400, [[68, 500000], [50, 300000], [35, 300000], [20, -200000], [5, 250000]]);
  await mkSav('demo-s2', 'EP-000002', 5, 0, [[40, 150000], [10, 100000]]);
  // Kès Ekonomi: three goals (one locked and on track, one reached, one behind)
  const mkGoal = async (id: string, no: string, who: number, goal: string, target: number, inDays: number, freq: 'weekly' | 'monthly', plan: number, locked: boolean, moves: [number, number][]) => {
    await db.savAccounts.put({ id, workspace_id: 'demo', client_id: people[who].id, account_no: no, currency: 'HTG', rate_bp: 0, min_interest_cents: 0, status: 'active', note: '', opened_at: new Date(real - 60 * DAY).toISOString(), closed_at: null, created_at: new Date(real - 60 * DAY).toISOString(),
      kind: 'goal', goal_name: goal, target_cents: target, target_date: new Date(real + inDays * DAY).toISOString().slice(0, 10), plan_freq: freq, plan_cents: plan, locked, unlocked_at: null, unlock_note: null });
    let b = 0;
    for (const [k, [daysAgo, amt]] of moves.entries()) { b += amt; const at4 = new Date(real - daysAgo * DAY).toISOString();
      await db.transactions.put({ id: `${id}-${k}`, workspace_id: 'demo', client_id: people[who].id, type: 'sav_in', currency: 'HTG', amount_cents: amt, effect_cents: amt, fee_cents: 0, session_id: null, group_id: null, hand_id: null, cycle: null, reverses_id: null, sav_account_id: id, note: null, occurred_at: at4, created_at: at4, client_ref: null, receipt_no: 'x', verify_code: null, balance_after_cents: b, progress_done: null, progress_total: null, sync: 'synced' }); }
  };
  await mkGoal('demo-g1', 'EK-000001', 1, 'Frè lekòl septanm', 2500000, 120, 'weekly', 150000, true, [[56, 150000], [49, 150000], [42, 150000], [35, 150000], [28, 150000], [21, 150000], [14, 150000], [7, 150000]]);
  await mkGoal('demo-g2', 'EK-000002', 2, 'Machandiz pou Nwèl', 800000, 20, 'monthly', 300000, false, [[55, 300000], [25, 300000], [3, 250000]]);
  await mkGoal('demo-g3', 'EK-000003', 6, 'Do kay la', 15000000, 300, 'monthly', 500000, true, [[50, 500000], [20, 300000]]);
  await mkLoan('demo-l3', 4, 500000, 250, 3, 100, 3, { status: 'paid', closed_at: new Date(real - 40 * DAY).toISOString() });  // paid off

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
    // &tour: behave like a brand-new account so the navigation guide is offered
    const fresh = new URLSearchParams(location.search).has('tour');
    auth.session = { user: { id: fresh ? `demo-${Date.now()}` : 'demo', created_at: fresh ? new Date().toISOString() : '2026-01-01T00:00:00Z', user_metadata: {} } } as never;
    auth.workspace = { id: 'demo', owner_id: 'demo', business_name: 'Kay Maryz Sèvis', phone: '+509 3700 1234', address: 'Delmas 33, Pòtoprens', plan: 'plus',
      modules: new URLSearchParams(location.search).has('new') ? null : ['tikane', 'sabotay', 'solidarite', 'kredi', 'epay', 'ekonomi'],   // &new = module menu of a new business
      trial_ends_at: new Date().toISOString(), plan_expires_at: new Date(Date.now() + 40 * DAY).toISOString(), receipt_seq: 0, created_at: '' };
    auth.plan = { code: 'plus', name: 'Plus', price_htg: 600, max_modules: 6, max_tikane_month: 20, max_sabotay_month: 20, offline_enabled: true, participant_links: true, max_sol_funds: 10, max_loans: 200, max_epay: 400, max_goals: 400 };
    // &onboard: a signed-in account with no business yet (the creation guide)
    if (new URLSearchParams(location.search).has('onboard')) { auth.workspace = null; auth.needsWorkspace = true; }
    lock.attach('demo');
    auth.ready = true;
  };
}
