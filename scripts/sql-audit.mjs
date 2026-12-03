// npm run audit:sql — applies every migration to a real PostgreSQL (PGlite, in memory) configured like
// Supabase (anon/authenticated roles, default grants on new objects), then attacks it. Run before every deploy.
// SQL audit: run every migration on a real PostgreSQL (PGlite) set up like Supabase, then attack it.
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { fileURLToPath } from 'url';
const MIG = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  PASS', msg); } else { fail++; console.log('  FAIL', msg); } };
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function err(fn) { try { await fn(); return null; } catch (e) { return String(e.message); } }
async function as(uid, fn, headers = '{"x-forwarded-for":"1.2.3.4"}') {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false)`, [uid ?? '', headers]);
  try { return await fn(); } finally { await db.exec('reset role'); }
}

// ---- Supabase-like environment
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  -- Supabase grants everything on NEW objects to the API roles by default: reproduce it
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`);

console.log('\n== 1. migrations apply in order');
for (const f of fs.readdirSync(MIG).filter((x) => x.endsWith('.sql')).sort()) {
  const e = await err(() => db.exec(fs.readFileSync(path.join(MIG, f), 'utf8')));
  ok(!e, `${f}${e ? ' -> ' + e : ''}`);
  if (e) process.exit(1);
}

const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', ADM = '33333333-3333-3333-3333-333333333333';
await q(`insert into auth.users values ($1),($2),($3)`, [U1, U2, ADM]);
await q(`insert into platform_admins values ($1)`, [ADM]);

console.log('\n== 2. accounts, trial, server timestamps');
const w1 = (await as(U1, () => q(`select * from create_workspace('Kay Maryz')`)))[0];
await as(U2, () => q(`select * from create_workspace('Lakay Jean')`));
const days = (Date.parse(w1.trial_ends_at) - Date.now()) / 864e5;
ok(days > 14.9 && days < 15.1, `new account gets a 15-day trial (${days.toFixed(2)} d)`);
const C1 = 'c1111111-0000-0000-0000-000000000001';
await as(U1, () => q(`insert into clients (id, workspace_id, name, created_at) values ($1, $2, 'Rose Pierre', '2020-01-01')`, [C1, w1.id]));
const c = (await q(`select created_at from clients where id = $1`, [C1]))[0];
ok(new Date(c.created_at).getFullYear() >= 2026, 'a client cannot backdate created_at (quota bypass closed)');

console.log('\n== 3. plan quota (Free = 1 Ti Kane per month), idempotent replay');
const S1 = 'a1111111-0000-0000-0000-000000000001';
const sess = (id, extra = '') => as(U1, () => q(`insert into tikane_sessions (id, workspace_id, name, kind, base_cents, currency, deposits_target, frequency, fee_kind, fee_value${extra ? ', created_at' : ''})
  values ($1, $2, 'Kanè', 'fixed', 10000, 'HTG', 3, 'daily', 'deposits', 1${extra ? ", '2020-01-01'" : ''}) on conflict (id) do nothing`, [id, w1.id]));
ok(!(await err(() => sess(S1))), 'first Ti Kane accepted (fee = first deposit)');
ok(!(await err(() => sess(S1))), 'offline replay of the same row does not fail (quota trigger idempotent)');
ok((await err(() => sess('a1111111-0000-0000-0000-000000000002', 'backdated')))?.includes('quota_exceeded'), 'second Ti Kane refused on Free, even with a backdated created_at');
await q(`update workspaces set plan = 'plus', plan_expires_at = now() + interval '30 days' where id = $1`, [w1.id]);
const feeErr = await err(() => as(U1, () => q(`insert into tikane_sessions (workspace_id, name, kind, base_cents, currency, deposits_target, frequency, fee_kind, fee_value) values ($1,'Bad','fixed',100,'HTG',3,'daily','deposits',3)`, [w1.id])));
ok(feeErr?.includes('tikane_fee_ok'), 'fee that eats every deposit is refused by the database (' + feeErr + ')');
await q(`update workspaces set plan = 'free', plan_expires_at = null where id = $1`, [w1.id]);

console.log('\n== 4. frozen money terms, editable rules with history');
ok((await err(() => as(U1, () => q(`update tikane_sessions set base_cents = 1 where id = $1`, [S1]))))?.includes('field_locked'), 'base amount cannot be changed');
ok((await err(() => as(U1, () => q(`update tikane_sessions set fee_value = 0, fee_kind = 'none' where id = $1`, [S1]))))?.includes('field_locked'), 'fee cannot be changed after creation');
ok(!(await err(() => as(U1, () => q(`update tikane_sessions set rules = 'Depo chak maten', name = 'Kanè Desanm' where id = $1`, [S1])))), 'rules and name can be edited');
ok((await q(`select count(*)::int n from rule_history where ref_id = $1`, [S1]))[0].n === 1, 'previous rules kept in rule_history');

console.log('\n== 5. money engine with fees');
await as(U1, () => q(`insert into tikane_members (workspace_id, session_id, client_id) values ($1,$2,$3)`, [w1.id, S1, C1]));
const rt = (args) => as(U1, () => q(`select * from record_transaction(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')})`, Object.values(args)));
const d1 = (await rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S1 }))[0];
ok(d1.fee_cents == 10000 && d1.effect_cents == 0, `deposit #1 goes to the organizer (fee ${d1.fee_cents}, effect ${d1.effect_cents})`);
const d2 = (await rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S1 }))[0];
ok(d2.fee_cents == 0 && d2.effect_cents == 10000 && d2.balance_after_cents == 10000, 'deposit #2 is the member\'s money');
ok(/^BNK-\d{8}-\d{6}$/.test(d2.receipt_no) && /^[0-9A-F]{8}$/.test(d2.verify_code), `server receipt ${d2.receipt_no} / ${d2.verify_code}`);
ok((await err(() => rt({ p_type: 'withdrawal', p_client_id: C1, p_session_id: S1, p_amount_cents: 20000 })))?.includes('insufficient_balance'), 'cannot withdraw the organizer fee');
ok((await err(() => rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S1, p_amount_cents: 5 })))?.includes('wrong_amount'), 'wrong deposit amount refused');
const ref = 'f0000000-0000-0000-0000-000000000001';
const r1 = (await rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S1, p_client_ref: ref }))[0];
const r2 = (await rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S1, p_client_ref: ref }))[0];
ok(r1.id === r2.id, 'offline replay with the same client_ref returns the same transaction (no double deposit)');
ok((await err(() => rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S1 })))?.includes('deposits_complete'), 'no 4th deposit on a 3-deposit Ti Kane');
const rv = (await rt({ p_type: 'reversal', p_client_id: C1, p_reverses_id: d1.id }))[0];
ok(rv.effect_cents == 0 && rv.fee_cents == 0, 'reversal of the fee deposit is allowed and neutral for the balance');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C1, p_reverses_id: d1.id })))?.includes('already_reversed'), 'a transaction cannot be reversed twice');

console.log('\n== 6. ledger is append-only, tenants are isolated');
ok((await err(() => as(U1, () => q(`update transactions set amount_cents = 1 where id = $1`, [d2.id])))) != null, 'organizer cannot UPDATE a transaction');
ok((await err(() => as(U1, () => q(`delete from transactions where id = $1`, [d2.id])))) != null, 'organizer cannot DELETE a transaction');
ok((await err(() => as(U1, () => q(`insert into transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, session_id, created_by, receipt_seq, receipt_no, verify_code) values ($1,$2,'deposit','HTG',1,1000000,$3,$4,99,'FAKE','X')`, [w1.id, C1, S1, U1])))) != null, 'organizer cannot INSERT a fake transaction directly');
ok((await as(U2, () => q(`select * from clients`))).length === 0, 'another business sees none of these clients');
ok((await as(U2, () => q(`select * from transactions`))).length === 0, 'another business sees none of these transactions');
ok((await err(() => as(U2, () => q(`select * from record_transaction(p_type => 'deposit', p_client_id => $1, p_session_id => $2)`, [C1, S1]))))?.includes('client_not_found'), 'another business cannot write into this account');
ok((await err(() => as(U2, () => q(`update clients set name = 'Hacked' where id = $1`, [C1])))) == null && (await q(`select name from clients where id=$1`, [C1]))[0].name === 'Rose Pierre', 'another business cannot rename this client (RLS: 0 rows)');
ok((await err(() => as(null, () => q(`select * from clients`)))) != null, 'anonymous visitor cannot read clients');
ok((await err(() => as(null, () => q(`select * from record_transaction(p_type => 'deposit', p_client_id => $1)`, [C1])))) != null, 'anonymous visitor cannot call record_transaction');
ok((await as(null, () => q(`select * from api_rate`).catch(() => []))).length === 0, 'rate-limit table not readable from the API');
ok((await err(() => as(U1, () => q(`select rate_limit('x', 1)`)))) != null, 'rate_limit() not callable from the API');

console.log('\n== 7. Sabotay with a percentage fee');
await q(`update workspaces set plan = 'basic', plan_expires_at = now() + interval '30 days' where id = $1`, [w1.id]);
const C2 = 'c1111111-0000-0000-0000-000000000002', G1 = 'b1111111-0000-0000-0000-000000000001';
await as(U1, () => q(`insert into clients (id, workspace_id, name) values ($1,$2,'Jean Baptiste')`, [C2, w1.id]));
await as(U1, () => q(`insert into sabotay_groups (id, workspace_id, name, amount_cents, currency, frequency, fee_kind, fee_value) values ($1,$2,'Sòl',10000,'HTG','weekly','percent',500)`, [G1, w1.id]));
const H = ['d1111111-0000-0000-0000-000000000001', 'd1111111-0000-0000-0000-000000000002'];
await as(U1, () => q(`select sabotay_add_hands($1,$2,1,null,array[$3]::uuid[])`, [G1, C1, H[0]]));
await as(U1, () => q(`select sabotay_add_hands($1,$2,1,null,array[$3]::uuid[])`, [G1, C2, H[1]]));
await as(U1, () => q(`select sabotay_add_hands($1,$2,1,null,array[$3]::uuid[])`, [G1, C2, H[1]]));
ok((await q(`select count(*)::int n from sabotay_hands where group_id=$1`, [G1]))[0].n === 2, 'replayed add_hands does not duplicate hands');
ok((await err(() => rt({ p_type: 'payout', p_client_id: C1, p_group_id: G1 })))?.includes('contributions_missing'), 'pot cannot be paid before every contribution');
await rt({ p_type: 'contribution', p_client_id: C1, p_group_id: G1, p_hand_id: H[0] });
await rt({ p_type: 'contribution', p_client_id: C2, p_group_id: G1, p_hand_id: H[1] });
const po = (await rt({ p_type: 'payout', p_client_id: C1, p_group_id: G1 }))[0];
ok(po.amount_cents == 20000 && po.fee_cents == 1000 && po.client_id === C1, `pot 20000 to hand #1, organizer keeps 5 % = ${po.fee_cents}`);
ok((await err(() => as(U1, () => q(`update sabotay_groups set amount_cents = 1 where id=$1`, [G1]))))?.includes('field_locked'), 'Sabotay contribution amount frozen');

console.log('\n== 8. participant page (Basic = page, Plus = premium, Free = none)');
const token = (await as(U1, () => q(`select create_participant_link($1, 30) t`, [C1])))[0].t;
ok(/^[0-9a-f]{64}$/.test(token), 'secret token is 64 hex chars, returned once');
ok((await q(`select count(*)::int n from participant_links where token_hash = $1`, [token]))[0].n === 0, 'raw token is never stored (hash only)');
ok((await err(() => as(U1, () => q(`select token_hash from participant_links`)))) != null, 'token hash column not readable by the organizer');
let p = (await as(null, () => q(`select participant_portal($1) j`, [token])))[0].j;
ok(p?.client === 'Rose Pierre' && p.premium === false && p.tikane[0].fees_cents == 0, `anonymous holder of the link sees the statement (Basic, premium=${p?.premium})`);
ok(p.tikane[0].transactions.length > 0 && p.sabotay[0].hands[0].received === true, 'statement contains deposits and Sabotay turn');
await q(`update workspaces set plan = 'plus' where id = $1`, [w1.id]);
p = (await as(null, () => q(`select participant_portal($1) j`, [token])))[0].j;
ok(p.premium === true, 'Plus plan gets the premium client page');
ok((await as(null, () => q(`select participant_portal($1) j`, ['0'.repeat(64)])))[0].j === null, 'wrong token: nothing returned');
await q(`update workspaces set plan = 'free' where id = $1`, [w1.id]);
p = (await as(null, () => q(`select participant_portal($1) j`, [token])))[0].j;
ok(p?.error === 'links_not_in_plan', 'Free plan: client page disabled');
ok((await err(() => as(U1, () => q(`select create_participant_link($1, 30)`, [C1]))))?.match(/links_not_in_plan|workspace_readonly/), 'Free plan cannot create client links');

console.log('\n== 9. receipt check + rate limit');
let v = (await as(null, () => q(`select verify_receipt($1,$2) j`, [d2.receipt_no, d2.verify_code.toLowerCase()])))[0].j;
ok(v.valid === true && v.client === 'Rose', 'genuine receipt verified (first name only, no balance leaked)');
v = (await as(null, () => q(`select verify_receipt($1,$2) j`, [d2.receipt_no, 'AAAAAAAA'])))[0].j;
ok(v.valid === false, 'wrong code: invalid');
let limited = false;
for (let i = 0; i < 25 && !limited; i++) limited = !!(await err(() => as(null, () => q(`select verify_receipt('BNK-x', 'y')`), '{"x-forwarded-for":"9.9.9.9"}')))?.includes('rate_limited');
ok(limited, 'brute force on receipt codes is rate limited per IP');

console.log('\n== 10. subscription payments (MonCash / NatCash)');
ok((await err(() => as(U1, () => q(`select submit_payment('basic',1,'moncash','50937000000','ABC123', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`))))?.includes('method_unavailable'), 'no payment before the admin publishes a number');
ok((await err(() => as(U1, () => q(`select admin_set_payment_method('moncash','50937000000','BN',true)`))))?.includes('forbidden'), 'organizer cannot change the payment number');
await as(ADM, () => q(`select admin_set_payment_method('moncash','50937000000','Biznis Nimerik',true,'Mete non biznis ou nan nòt la')`));
const pr = (await as(U1, () => q(`select * from submit_payment('plus',3,'moncash','509 3700 0000','abc123', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`)))[0];
ok(pr.amount_htg === 1500 && pr.status === 'pending' && pr.transaction_ref === 'ABC123', `amount computed by the server: ${pr.amount_htg} HTG`);
ok((await err(() => as(U2, () => q(`select submit_payment('basic',1,'moncash','50937000001','ABC123', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`))))?.includes('duplicate_reference'), 'one MonCash transfer cannot pay twice');
ok((await as(U2, () => q(`select * from payment_requests`))).length === 0, 'businesses cannot see each other\'s payments');
ok((await err(() => as(U1, () => q(`select admin_review_payment($1, true)`, [pr.id]))))?.includes('forbidden'), 'organizer cannot approve their own payment');
ok((await err(() => as(U1, () => q(`update payment_requests set status = 'approved' where id = $1`, [pr.id])))) != null || (await q(`select status from payment_requests where id=$1`, [pr.id]))[0].status === 'pending', 'organizer cannot flip the status directly');
await as(ADM, () => q(`select admin_review_payment($1, true)`, [pr.id]));
const w = (await q(`select plan, plan_expires_at from workspaces where id = $1`, [w1.id]))[0];
const months = (Date.parse(w.plan_expires_at) - Date.now()) / (864e5 * 30.4);
ok(w.plan === 'plus' && months > 2.9 && months < 3.1, `approval activates Plus for 3 months (${months.toFixed(2)})`);
ok((await err(() => as(ADM, () => q(`select admin_review_payment($1, true)`, [pr.id]))))?.includes('already_reviewed'), 'a payment cannot be approved twice');
ok((await err(() => as(null, () => q(`select submit_payment('basic',1,'moncash','50937000000','ZZZ999', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`)))) != null, 'anonymous cannot submit payments');


console.log('\n== 11. fixes from the security review');
let spoofBlocked = false;
for (let i = 0; i < 130 && !spoofBlocked; i++) spoofBlocked = !!(await err(() => as(null, () => q(`select verify_receipt($1, 'y')`, ['BNK-' + i]), `{"x-forwarded-for":"10.0.${i % 250}.${i}, 7.7.7.7"}`)))?.includes('rate_limited');
ok(spoofBlocked, 'rotating a fake left-most X-Forwarded-For does not escape the per-IP limit');
let cgnatOk = true;
for (let i = 0; i < 40; i++) { const e = await err(() => as(null, () => q(`select participant_portal($1)`, [i.toString(16).padEnd(64, 'a')]), '{"x-forwarded-for":"8.8.8.8"}')); if (e) { cgnatOk = false; console.log('   ', i, e); break; } }
ok(cgnatOk, '40 different participants behind one carrier IP are not blocked (per-link limit, not per-IP only)');
await q(`update workspaces set plan = 'plus', plan_expires_at = now() + interval '60 days' where id = $1`, [w1.id]);
const before = Date.parse((await q(`select plan_expires_at from workspaces where id=$1`, [w1.id]))[0].plan_expires_at);
const low = (await as(U1, () => q(`select * from submit_payment('basic',1,'moncash','50937000000','LOW001', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`)))[0];
await as(ADM, () => q(`select admin_review_payment($1, true)`, [low.id]));
const after = (await q(`select plan, plan_expires_at from workspaces where id=$1`, [w1.id]))[0];
ok(after.plan === 'plus' && Math.round((Date.parse(after.plan_expires_at) - before) / 864e5) === 15, `paying Basic during an active Plus keeps Plus and adds 250/500 of a month (+${Math.round((Date.parse(after.plan_expires_at) - before) / 864e5)} d)`);
await q(`update workspaces set plan = 'basic', plan_expires_at = now() + interval '30 days' where id = $1`, [w1.id]);
const up = (await as(U1, () => q(`select * from submit_payment('plus',1,'moncash','50937000000','UP0001', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`)))[0];
await as(ADM, () => q(`select admin_review_payment($1, true)`, [up.id]));
const upd = (await q(`select plan, plan_expires_at from workspaces where id=$1`, [w1.id]))[0];
const upDays = Math.round((Date.parse(upd.plan_expires_at) - Date.now()) / 864e5);
ok(upd.plan === 'plus' && upDays >= 44 && upDays <= 46, `upgrading Basic->Plus converts the 30 unused Basic days into 15 Plus days (total ${upDays} d)`);


console.log('\n== 12. payment proof photo + admin instructions');
const m = (await as(U1, () => q(`select account_number, instructions from payment_methods where code = 'moncash'`)))[0];
ok(m.account_number === '50937000000' && m.instructions === 'Mete non biznis ou nan nòt la', 'payers see the number and the instructions written by the admin');
ok((await err(() => as(U1, () => q(`select submit_payment('basic',1,'moncash','50937000000','NOPROOF1', null)`))))?.includes('proof_required'), 'a payment without a proof photo is refused');
const otherWs = (await q(`select id from workspaces where owner_id = $1`, [U2]))[0].id;
ok((await err(() => as(U1, () => q(`select submit_payment('basic',1,'moncash','50937000000','STEAL001', $1)`, [otherWs + '/proof-0001.jpg']))))?.includes('proof_required'), 'a business cannot attach a photo from another business folder');
ok((await err(() => as(U1, () => q(`select submit_payment('basic',1,'moncash','50937000000','TRAV0001', $1)`, [otherWs + '/../x.jpg']))))?.includes('proof_required'), 'path tricks in the proof name are refused');


console.log('\n== 13. business profile (receipt header) and participant address');
ok(!(await err(() => as(U1, () => q(`update workspaces set phone = '+509 3700 1111', address = 'Delmas 33, Pòtoprens' where owner_id = auth.uid()`)))), 'owner sets the business phone and location');
ok((await err(() => as(U1, () => q(`update workspaces set plan = 'plus', plan_expires_at = '2099-01-01' where owner_id = auth.uid()`)))) != null, 'owner still cannot give themselves a plan');
ok((await err(() => as(U1, () => q(`update workspaces set receipt_seq = 0 where owner_id = auth.uid()`)))) != null, 'owner cannot reset the receipt counter');
await as(U2, () => q(`update workspaces set phone = 'HACK' where id = $1`, [w1.id]));
ok((await q(`select phone from workspaces where id = $1`, [w1.id]))[0].phone === '+509 3700 1111', 'another business cannot change this profile');
ok(!(await err(() => as(U1, () => q(`update clients set address = 'Jacmel' where id = $1`, [C1])))), 'participant address can be recorded');
const U4 = '44444444-4444-4444-4444-444444444444'; await q(`insert into auth.users values ($1)`, [U4]);
const w4 = (await as(U4, () => q(`select * from create_workspace('Boutik Lakay', '509 4444 4444', 'Okap')`)))[0];
ok(w4.phone === '509 4444 4444' && w4.address === 'Okap', 'sign-up stores the business phone and location');
const vr = (await as(null, () => q(`select verify_receipt($1,$2) j`, [d2.receipt_no.toLowerCase(), d2.verify_code])))[0].j;
ok(vr.valid === true && vr.business_phone === '+509 3700 1111', 'receipt check (QR) shows the issuing business and its phone, even with a lower-case number');


console.log('\n== 14. platform admin: full control');
ok((await err(() => as(U1, () => q("select admin_overview()"))))?.includes('forbidden'), 'a business owner cannot open the admin dashboard');
const ov = (await as(ADM, () => q("select admin_overview() j")))[0].j;
ok(ov.businesses >= 3 && ov.revenue_total_htg >= 1500, 'admin dashboard: ' + ov.businesses + ' businesses, ' + ov.revenue_total_htg + ' HTG collected');
await as(ADM, () => q("select admin_update_workspace($1, 'basic', now() + interval '10 days', null, true)", [w1.id]));
ok((await err(() => as(U1, () => q("select * from record_transaction(p_type => 'deposit', p_client_id => $1, p_session_id => $2)", [C1, S1]))))?.includes('workspace_readonly'), 'a suspended business is read-only');
await as(ADM, () => q("select admin_update_workspace($1, 'plus', now() + interval '30 days', null, false)", [w1.id]));
const wsx = (await q("select plan, suspended from workspaces where id = $1", [w1.id]))[0];
ok(wsx.plan === 'plus' && wsx.suspended === false, 'admin can set any plan and reactivate');
ok((await err(() => as(U1, () => q("select admin_update_workspace($1, 'plus', now() + interval '999 days', null, false)", [w1.id]))))?.includes('forbidden'), 'a business cannot use the admin plan editor on itself');
ok((await err(() => as(U1, () => q("update workspaces set suspended = false where owner_id = auth.uid()")))) != null, 'a business cannot lift its own suspension');
ok((await err(() => as(ADM, () => q("select admin_remove_admin($1)", [ADM]))))?.includes('last_admin'), 'the last admin cannot be removed (no lock-out)');
ok((await err(() => as(U1, () => q("select admin_add_admin('x@y.z')"))))?.includes('forbidden'), 'a business owner cannot make themselves admin');
const wsl = await as(ADM, () => q("select * from admin_workspaces('')"));
ok(wsl.length >= 3 && 'owner_email' in wsl[0] && 'suspended' in wsl[0], 'admin sees every business with owner contact');

console.log('\n== 15. admin control panel: statistics, settings, plans, journal');
const st = (await as(ADM, () => q('select admin_stats() j')))[0].j;
ok(st.businesses >= 3 && st.months.length === 12 && st.days.length === 30, `stats: ${st.businesses} businesses, 12 months + 30 days series`);
ok(st.transactions > 0 && Number(st.volume.HTG) > 0 && st.active_methods === 1, `stats: ${st.transactions} transactions, volume HTG ${st.volume.HTG}, ${st.active_methods} payment method`);
ok((await err(() => as(U1, () => q('select admin_stats()'))))?.includes('forbidden'), 'a business owner cannot read platform statistics');
const page = await as(ADM, () => q(`select * from admin_workspaces('', 'all', 'tx', 2, 0)`));
ok(page.length === 2 && Number(page[0].total_count) >= 3 && Number(page[0].transactions) >= Number(page[1].transactions), 'businesses list: paging + total + sort by activity');
const paid = await as(ADM, () => q(`select * from admin_workspaces('', 'paid', 'new', 50, 0)`));
ok(paid.every((x) => x.plan !== 'free'), `status filter "paid" returns only paid plans (${paid.length})`);
const det = (await as(ADM, () => q('select admin_workspace_detail($1) j', [w1.id])))[0].j;
ok(det.clients >= 2 && det.payments.length >= 1 && !('receipt_seq' in det.workspace), 'business detail: counts, payments, no internal counters');
ok((await err(() => as(U2, () => q('select admin_workspace_detail($1)', [w1.id]))))?.includes('forbidden'), 'another business cannot open a business detail');
await as(ADM, () => q(`select admin_set_workspace_message($1, 'Peman ou a an reta')`, [w1.id]));
ok((await as(U1, () => q('select admin_message from workspaces where owner_id = auth.uid()')))[0].admin_message === 'Peman ou a an reta', 'the business sees the message the admin wrote to it');
ok((await err(() => as(U1, () => q(`update workspaces set admin_message = null where owner_id = auth.uid()`)))) != null, 'a business cannot erase the admin message');
await as(ADM, () => q(`select admin_set_note($1, 'Rele l lendi')`, [w1.id]));
ok((await err(() => as(U1, () => q('select * from admin_notes')))) != null, 'private admin notes are not readable by businesses');
ok((await err(() => as(U1, () => q(`select admin_set_note($1, 'x')`, [w1.id]))))?.includes('forbidden'), 'a business cannot write admin notes');
await as(ADM, () => q(`select admin_update_settings('Antretyen dimanch 6è', 'warn', 30, true, '+509 3700 0000', '50937000000', 'support@biznimerik.com')`));
const set = (await as(null, () => q('select * from app_settings')))[0];
ok(set.announcement === 'Antretyen dimanch 6è' && set.trial_days === 30, 'the announcement and support contacts are readable by every visitor');
ok((await err(() => as(U1, () => q(`update app_settings set announcement = 'hack'`)))) != null, 'a business cannot change the app settings');
ok((await err(() => as(U1, () => q(`select admin_update_settings('x','info',90,true,'','','')`))))?.includes('forbidden'), 'a business cannot call the settings editor');
const U5 = '55555555-5555-5555-5555-555555555555'; await q(`insert into auth.users values ($1)`, [U5]);
const w5 = (await as(U5, () => q(`select * from create_workspace('Ti Boutik')`)))[0];
const td = (Date.parse(w5.trial_ends_at) - Date.now()) / 864e5;
ok(td > 29.9 && td < 30.1, `new sign-ups get the trial length chosen by the admin (${td.toFixed(1)} d)`);
await as(ADM, () => q(`select admin_update_settings('', 'info', 15, false, '', '', '')`));
const U6 = '66666666-6666-6666-6666-666666666666'; await q(`insert into auth.users values ($1)`, [U6]);
ok((await err(() => as(U6, () => q(`select create_workspace('Fèmen')`))))?.includes('signups_closed'), 'closed sign-ups refuse new businesses');
await as(ADM, () => q(`select admin_update_settings('', 'info', 15, true, '', '', '')`));
await as(ADM, () => q(`select admin_update_plan('basic', 'Basic', 300, 4, 4, true, true)`));
ok((await q(`select price_htg from plans where code = 'basic'`))[0].price_htg === 300, 'admin changes the Basic price');
ok((await err(() => as(ADM, () => q(`select admin_update_plan('plus', 'Plus', 0, 5, 5, true, true)`))))?.includes('invalid_input'), 'a paid plan cannot be set to 0 HTG');
ok((await err(() => as(U1, () => q(`select admin_update_plan('plus', 'Plus', 1, 99, 99, true, true)`))))?.includes('forbidden'), 'a business cannot change plan prices');
const pays = await as(ADM, () => q(`select * from admin_payments('all', 50)`));
ok(pays.length >= 3 && pays[0].business_name, 'payments list carries the business name');
const jr = await as(ADM, () => q('select * from admin_audit(100, null)'));
ok(['PLAN', 'SETTINGS', 'METHOD'].every((a) => jr.some((x) => x.action === a)), 'journal records plan, settings and payment-number changes');
ok((await err(() => as(U1, () => q('select * from admin_audit(10, null)'))))?.includes('forbidden'), 'a business cannot read the admin journal');

console.log('\n== 16. a closed Ti Kane / Sabotay is final');
await q(`update workspaces set plan = 'plus', plan_expires_at = now() + interval '30 days', suspended = false where id = $1`, [w1.id]);
const S9 = 'a9999999-0000-0000-0000-000000000001', G9 = 'b9999999-0000-0000-0000-000000000001';
const H9 = ['d9999999-0000-0000-0000-000000000001', 'd9999999-0000-0000-0000-000000000002'];
await as(U1, () => q(`insert into tikane_sessions (id, workspace_id, name, kind, base_cents, currency, deposits_target, frequency, start_date) values ($1,$2,'Kanè fini','fixed',10000,'HTG',3,'daily', haiti_today() - 5)`, [S9, w1.id]));
await as(U1, () => q(`insert into tikane_members (workspace_id, session_id, client_id) values ($1,$2,$3)`, [w1.id, S9, C1]));
const d9 = (await rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S9 }))[0];
await as(U1, () => q(`insert into sabotay_groups (id, workspace_id, name, amount_cents, currency, frequency, start_date) values ($1,$2,'Sòl fini',10000,'HTG','weekly', haiti_today() - 5)`, [G9, w1.id]));
await as(U1, () => q(`select sabotay_add_hands($1,$2,1,null,array[$3]::uuid[])`, [G9, C1, H9[0]]));
await as(U1, () => q(`select sabotay_add_hands($1,$2,1,null,array[$3]::uuid[])`, [G9, C2, H9[1]]));
const c9 = (await rt({ p_type: 'contribution', p_client_id: C1, p_group_id: G9, p_hand_id: H9[0] }))[0];
ok(!(await err(() => as(U1, () => q(`update tikane_sessions set end_date = haiti_today() - 1 where id = $1`, [S9])))), 'an open Ti Kane can be closed');
await as(U1, () => q(`update sabotay_groups set end_date = haiti_today() - 1 where id = $1`, [G9]));
ok((await err(() => as(U1, () => q(`update tikane_sessions set end_date = null where id = $1`, [S9]))))?.includes('account_closed'), 'a closed Ti Kane cannot be reopened');
ok((await err(() => as(U1, () => q(`update tikane_sessions set name = 'Lòt', rules = 'x' where id = $1`, [S9]))))?.includes('account_closed'), 'a closed Ti Kane cannot be renamed or get new rules');
ok((await err(() => as(U1, () => q(`update sabotay_groups set end_date = haiti_today() + 30 where id = $1`, [G9]))))?.includes('account_closed'), 'a closed Sabotay cannot be reopened');
ok(!(await err(() => as(U1, () => q(`insert into tikane_sessions (id, workspace_id, name, kind, base_cents, currency, deposits_target, frequency, start_date, end_date) select id, workspace_id, name, kind, base_cents, currency, deposits_target, frequency, start_date, end_date from tikane_sessions where id = $1 on conflict (id) do update set name = excluded.name, end_date = excluded.end_date`, [S9])))), 'offline replay of the same closed row is harmless');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C1, p_reverses_id: d9.id })))?.includes('account_closed'), 'no reversal in a closed Ti Kane');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C1, p_reverses_id: c9.id })))?.includes('account_closed'), 'no reversal in a closed Sabotay');
ok((await err(() => as(U1, () => q(`select sabotay_move_hand($1, 1)`, [H9[1]]))))?.includes('account_closed'), 'hands of a closed Sabotay cannot be reordered');
ok((await err(() => rt({ p_type: 'deposit', p_client_id: C1, p_session_id: S9 })))?.includes('session_ended'), 'no deposit in a closed Ti Kane');
ok(!(await err(() => rt({ p_type: 'withdrawal', p_client_id: C1, p_session_id: S9, p_amount_cents: 10000 }))), 'money owed can still be withdrawn from a closed Ti Kane');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
