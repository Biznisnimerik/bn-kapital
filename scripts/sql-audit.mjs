// npm run audit:sql — applies every migration to a real PostgreSQL (PGlite, in memory) configured like
// Supabase (anon/authenticated roles, default grants on new objects), then attacks it. Run before every deploy.
// SQL audit: run every migration on a real PostgreSQL (PGlite) set up like Supabase, then attack it.
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { fileURLToPath } from 'url';
const MIG = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');

const db = new PGlite({ extensions: { pgcrypto } });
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
  create schema extensions; create extension pgcrypto schema extensions;
  create schema auth;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant execute on function auth.jwt() to anon, authenticated;
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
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
ok((await err(() => sess('a1111111-0000-0000-0000-000000000002', 'backdated')))?.match(/quota_exceeded|trial_one_each/), 'second Ti Kane refused on Free, even with a backdated created_at');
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
let v = (await as(U2, () => q(`select verify_receipt($1,$2) j`, [d2.receipt_no, d2.verify_code.toLowerCase()])))[0].j;
ok(v.valid === true && v.client === 'Rose', 'genuine receipt verified (first name only, no balance leaked)');
v = (await as(U2, () => q(`select verify_receipt($1,$2) j`, [d2.receipt_no, 'AAAAAAAA'])))[0].j;
ok(v.valid === false, 'wrong code: invalid');
let limited = false;
for (let i = 0; i < 25 && !limited; i++) limited = !!(await err(() => as(U2, () => q(`select verify_receipt('BNK-x', 'y')`), '{"x-forwarded-for":"9.9.9.9"}')))?.includes('rate_limited');
ok(limited, 'brute force on receipt codes is rate limited per IP');

console.log('\n== 10. subscription payments (MonCash / NatCash)');
ok((await err(() => as(U1, () => q(`select submit_payment('basic',1,'moncash','50937000000','ABC123', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`))))?.includes('method_unavailable'), 'no payment before the admin publishes a number');
ok((await err(() => as(U1, () => q(`select admin_set_payment_method('moncash','50937000000','BN',true)`))))?.includes('forbidden'), 'organizer cannot change the payment number');
await as(ADM, () => q(`select admin_set_payment_method('moncash','50937000000','Biznis Nimerik',true,'Mete non biznis ou nan nòt la')`));
const pr = (await as(U1, () => q(`select * from submit_payment('plus',3,'moncash','509 3700 0000','abc123', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0001.jpg')`)))[0];
ok(pr.amount_htg === 1710 && pr.status === 'pending' && pr.transaction_ref === 'ABC123', `amount computed by the server: ${pr.amount_htg} HTG`);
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
for (let i = 0; i < 130 && !spoofBlocked; i++) spoofBlocked = !!(await err(() => as(U2, () => q(`select verify_receipt($1, 'y')`, ['BNK-' + i]), `{"x-forwarded-for":"10.0.${i % 250}.${i}, 7.7.7.7"}`)))?.includes('rate_limited');
ok(spoofBlocked, 'rotating a fake left-most X-Forwarded-For does not escape the per-IP limit');
let cgnatOk = true;
for (let i = 0; i < 40; i++) { const e = await err(() => as(null, () => q(`select participant_portal($1)`, [i.toString(16).padEnd(64, 'a')]), '{"x-forwarded-for":"8.8.8.8"}')); if (e) { cgnatOk = false; console.log('   ', i, e); break; } }
ok(cgnatOk, '40 different participants behind one carrier IP are not blocked (per-link limit, not per-IP only)');
await q(`update workspaces set plan = 'plus', plan_expires_at = now() + interval '60 days' where id = $1`, [w1.id]);
const before = Date.parse((await q(`select plan_expires_at from workspaces where id=$1`, [w1.id]))[0].plan_expires_at);
const low = (await as(U1, () => q(`select * from submit_payment('basic',1,'moncash','50937000000','LOW001', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0002.jpg')`)))[0];
await as(ADM, () => q(`select admin_review_payment($1, true)`, [low.id]));
const after = (await q(`select plan, plan_expires_at from workspaces where id=$1`, [w1.id]))[0];
ok(after.plan === 'plus' && Math.round((Date.parse(after.plan_expires_at) - before) / 864e5) === 12, `paying Basic during an active Plus keeps Plus and adds 250/600 of a month (+${Math.round((Date.parse(after.plan_expires_at) - before) / 864e5)} d)`);
await q(`update workspaces set plan = 'basic', plan_expires_at = now() + interval '30 days' where id = $1`, [w1.id]);
const up = (await as(U1, () => q(`select * from submit_payment('plus',1,'moncash','50937000000','UP0001', (select id from workspaces where owner_id = auth.uid())::text || '/proof-0003.jpg')`)))[0];
await as(ADM, () => q(`select admin_review_payment($1, true)`, [up.id]));
const upd = (await q(`select plan, plan_expires_at from workspaces where id=$1`, [w1.id]))[0];
const upDays = Math.round((Date.parse(upd.plan_expires_at) - Date.now()) / 864e5);
ok(upd.plan === 'plus' && upDays >= 42 && upDays <= 44, `upgrading Basic->Plus converts the 30 unused Basic days into 12.5 Plus days (total ${upDays} d)`);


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
const vr = (await as(U2, () => q(`select verify_receipt($1,$2) j`, [d2.receipt_no.toLowerCase(), d2.verify_code])))[0].j;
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
ok(st.transactions > 0 && Number(st.volume.HTG) > 0 && st.active_methods >= 1, `stats: ${st.transactions} transactions, volume HTG ${st.volume.HTG}, ${st.active_methods} payment method`);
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

console.log('\n== 16b. agent accounts, multi-month discount');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('natcash','12345','Remy',true,'','agent')`))))?.includes('invalid_agent'), 'an agent code must have exactly 6 digits');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('natcash','123456','',true,'','agent')`))))?.includes('invalid_agent'), 'an agent account needs its account name');
await as(ADM, () => q(`select admin_set_payment_method('natcash','12 34 56','Biznis Nimerik',true,'','agent')`));
const ag = (await q(`select account_kind, account_number from payment_methods where code = 'natcash'`))[0];
ok(ag.account_kind === 'agent' && ag.account_number === '123456', 'agent code of 6 digits saved (spaces removed)');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('moncash','3712','X',true)`))))?.includes('invalid_phone'), 'a phone number needs 8 digits or more');
ok((await err(() => as(U1, () => q(`select admin_set_payment_method('natcash','654321','Volè',true,'','agent')`))))?.includes('forbidden'), 'a business cannot change the agent account');
const bill = (await q(`select billing_amount(250,1) a, billing_amount(250,3) b, billing_amount(250,6) c, billing_amount(250,12) d, billing_amount(600,12) e`))[0];
ok(bill.a === 250 && bill.b === 713 && bill.c === 1350 && bill.d === 2500 && bill.e === 6000, `Basic 1/3/6/12 months = ${bill.a}/${bill.b}/${bill.c}/${bill.d} HTG, Plus 12 months = ${bill.e}`);

console.log('\n== 16c. Binance / Meru: price in US dollars at the BRH rate');
await q(`update workspaces set suspended = false where id = $1`, [w1.id]);
ok((await err(() => as(U1, () => q(`select admin_set_usd_rate(1, haiti_today())`))))?.includes('forbidden'), 'a business cannot set the exchange rate');
ok((await err(() => as(ADM, () => q(`select admin_set_usd_rate(5, haiti_today())`))))?.includes('invalid_input'), 'an absurd rate is refused');
await as(ADM, () => q(`select admin_set_payment_method('binance','123 456 789','Biznis Nimerik',true,'','pay_id','https://s.binance.com/abc')`));
const proof = (uid) => as(uid, () => q(`select id::text || '/proof-usd1.jpg' p from workspaces where owner_id = auth.uid()`));
const pp = (await proof(U1))[0].p;
await q(`update app_settings set usd_rate = null`);
ok((await err(() => as(U1, () => q(`select submit_payment('basic',1,'binance','987654321','4012345678901234567',$1)`, [pp]))))?.includes('rate_missing'), 'no dollar payment before the admin sets the rate');
await as(ADM, () => q(`select admin_set_usd_rate(130.8406, haiti_today() - 2)`));
const usd = (await as(U1, () => q(`select * from submit_payment('basic',12,'binance','987654321','4012345678901234567',$1)`, [pp])))[0];
const bp = (await q(`select price_htg from plans where code = 'basic'`))[0].price_htg, exp12 = bp * 10, expUsd = Math.round(exp12 * 100 / 130.8406);
ok(usd.currency === 'USD' && usd.amount_htg === exp12 && usd.amount_usd_cents === expUsd && Number(usd.usd_rate) === 130.8406, `Basic 12 months by Binance = ${exp12} HTG / 130.8406 = ${usd.amount_usd_cents / 100}`);
const htgPay = (await as(U1, () => q(`select * from submit_payment('basic',1,'moncash','37001111','HTG777',$1)`, [pp.replace(/[.]jpg$/, '-2.jpg')])))[0];
ok(htgPay.currency === 'HTG' && htgPay.amount_usd_cents === null, 'MonCash stays in gourdes');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('meru','pa-yon-imel','Remy',true,'','email')`))))?.includes('invalid_email'), 'Meru needs a valid e-mail');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('meru','x@y.com','Remy',true,'','email','http://evil.com')`))))?.includes('invalid_link'), 'only https links are accepted');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('binance','123456789','Remy',true,'','phone')`))))?.includes('invalid_input'), 'each method keeps its own account type');
ok(!(await err(() => as(ADM, () => q(`select admin_set_payment_method('binance','','Biznis Nimerik',true,'','pay_id','https://s.binance.com/abcd1234')`)))), 'Binance can be published with its payment link only');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_method('binance','','Biznis Nimerik',true,'','pay_id','')`))))?.includes('invalid_pay_id'), 'Binance needs a Pay ID or a link');
ok(!(await err(() => as(ADM, () => q(`select admin_set_payment_method('meru','','Biznis Nimerik',true,'','email','https://pay.getmeru.com/x1')`)))), 'Meru can be published with its payment link only');
await as(ADM, () => q(`select admin_set_payment_method('binance','123 456 789','Biznis Nimerik',true,'','pay_id','https://s.binance.com/abc')`));
const ap = await as(ADM, () => q(`select * from admin_payments('pending', 50)`));
ok(ap.some((x) => x.currency === 'USD' && x.amount_usd_cents === expUsd), 'admin sees the dollar amount to check');
await as(ADM, () => q(`select admin_review_payment($1, false, 'Tès')`, [usd.id])); await as(ADM, () => q(`select admin_review_payment($1, false, 'Tès')`, [htgPay.id]));

console.log('\n== 17. modules chosen by the business');
ok(!(await err(() => as(U1, () => q(`select set_modules(array['tikane','sabotay','solidarite'])`)))), 'Plus business turns on Kes Solidarite next to Ti Kane and Sabotay');
ok((await err(() => as(U1, () => q(`select set_modules(array['bank'])`))))?.includes('invalid_input'), 'a module that does not exist cannot be chosen');
ok((await err(() => as(U1, () => q(`update workspaces set modules = array['tikane'] where owner_id = auth.uid()`)))) != null, 'modules cannot be changed by a direct update');
const w2 = (await q(`select id from workspaces where business_name = 'Lakay Jean'`))[0];
await q(`update workspaces set plan = 'basic', plan_expires_at = now() + interval '30 days', suspended = false where id = $1`, [w2.id]);
ok(!(await err(() => as(U2, () => q(`select set_modules(array['solidarite'])`)))), 'Basic business picks its one module');
ok((await err(() => as(U2, () => q(`select set_modules(array['solidarite','tikane'])`))))?.includes('modules_limit'), 'Basic cannot add a second module');
const U7 = '77777777-7777-7777-7777-777777777777'; await q(`insert into auth.users values ($1)`, [U7]);
const w7 = (await as(U7, () => q(`select * from create_workspace('Nouvo Kès')`)))[0];
ok(w7.modules === null, 'a new business has not chosen its modules yet (the app asks first)');
ok((await err(() => as(U7, () => q(`select set_modules(array['tikane','sabotay','solidarite'])`))))?.includes('modules_limit'), 'the free trial is limited to 2 modules');
ok(!(await err(() => as(U7, () => q(`select set_modules(array['tikane','solidarite'])`)))), 'during the trial 2 modules can be chosen');

console.log('\n== 18. Kes Solidarite: contributions, requests, proof, committee, payout');
const sol = (sql, p = []) => as(U1, () => q(sql, p));
const F1 = 'f1111111-0000-0000-0000-000000000001', F2 = 'f1111111-0000-0000-0000-000000000002';
const C3 = 'c1111111-0000-0000-0000-000000000003', C4 = 'c1111111-0000-0000-0000-000000000004';
await sol(`insert into clients (id, workspace_id, name) values ($1,$3,'Jak Desir'),($2,$3,'Mari Jozef')`, [C3, C4, w1.id]);
await sol(`insert into sol_funds (id, workspace_id, name, currency, contribution_cents, frequency, start_date, approvals_required, max_aid_cents, events)
  values ($1,$2,'Kès Lakou',  'HTG', 50000, 'monthly', haiti_today(), 2, 300000, array['deces','maladi'])`, [F1, w1.id]);
const M = {};
for (const [k, cid, role] of [['p', C1, 'president'], ['t', C2, 'treasurer'], ['m', C3, 'member'], ['s', C4, 'secretary']])
  M[k] = (await sol(`insert into sol_members (workspace_id, fund_id, client_id, role, joined_on) values ($1,$2,$3,$4,'2020-01-01') returning *`, [w1.id, F1, cid, role]))[0];
ok(M.m.joined_on.toISOString?.().slice(0, 10) !== '2020-01-01' && String(M.m.joined_on).slice(0, 4) !== '2020', 'join date is set by the server (the waiting period cannot be skipped)');
const REF = 'e1111111-0000-0000-0000-000000000001';
const k1 = (await sol(`select * from sol_contribute($1,$2,$3)`, [F1, M.m.id, REF]))[0];
const k1b = (await sol(`select * from sol_contribute($1,$2,$3)`, [F1, M.m.id, REF]))[0];
ok(k1.id === k1b.id && Number(k1.amount_cents) === 50000 && k1.type === 'sol_in' && k1.receipt_no.startsWith('BNK-'), 'contribution = fixed amount with a receipt; an offline replay is not counted twice');
await sol(`select sol_contribute($1,$2)`, [F1, M.p.id]); await sol(`select sol_contribute($1,$2)`, [F1, M.t.id]);
const k4 = (await sol(`select * from sol_contribute($1,$2)`, [F1, M.s.id]))[0];
ok(Number(k4.balance_after_cents) === 200000, `fund balance after 4 contributions = 2000 HTG (${Number(k4.balance_after_cents) / 100})`);
ok((await err(() => sol(`update sol_funds set contribution_cents = 1 where id = $1`, [F1])))?.includes('field_locked'), 'the contribution amount of a fund cannot be changed afterwards');
ok((await err(() => sol(`select sol_submit_request($1,'lekol',haiti_today(),'Frè lekòl',10000)`, [M.m.id])))?.includes('event_not_covered'), 'help only for the events the fund covers');
ok((await err(() => sol(`select sol_submit_request($1,'deces',haiti_today(),'Lanmò manman l',400000)`, [M.m.id])))?.includes('above_max_aid'), 'help above the fund maximum is refused');
const R1 = (await sol(`select * from sol_submit_request($1,'deces',haiti_today()-2,'Lanmò manman l','150000','Akt desè wè')`, [M.m.id]))[0];
ok(R1.status === 'submitted', 'member submits a request');
ok((await err(() => sol(`select sol_submit_request($1,'maladi',haiti_today(),'Lòt',1000)`, [M.m.id])))?.includes('request_open'), 'one open request per member at a time');
ok((await err(() => sol(`insert into sol_requests (workspace_id, fund_id, member_id, client_id, event, event_date, description, amount_requested_cents, created_by, status) values ($1,$2,$3,$4,'deces',haiti_today(),'xxx',1,auth.uid(),'approved')`, [w1.id, F1, M.m.id, C3]))) != null, 'a request cannot be written directly as approved');
ok((await err(() => sol(`select sol_vote($1,$2,true)`, [R1.id, M.p.id])))?.includes('wrong_status'), 'no vote before the proof is verified');
ok((await err(() => sol(`select sol_verify_request($1,'')`, [R1.id])))?.includes('proof_note_required'), 'verification needs a note on the proof seen');
await sol(`select sol_verify_request($1,'Akt desè Leta Sivil #4521, wè pa Prezidan')`, [R1.id]);
ok((await err(() => sol(`select sol_vote($1,$2,true)`, [R1.id, M.m.id])))?.includes('not_committee'), 'a simple member does not vote');
const v1 = (await sol(`select * from sol_vote($1,$2,true)`, [R1.id, M.p.id]))[0];
ok(v1.status === 'verified', '1 approval of 2 required: still waiting');
ok((await err(() => sol(`select sol_vote($1,$2,true)`, [R1.id, M.p.id]))) != null, 'a committee member votes only once');
const v2 = (await sol(`select * from sol_vote($1,$2,true)`, [R1.id, M.t.id]))[0];
ok(v2.status === 'approved' && Number(v2.amount_approved_cents) === 150000, '2 approvals: request approved');
const pay1 = (await sol(`select * from sol_pay_request($1)`, [R1.id]))[0];
ok(pay1.type === 'sol_aid' && Number(pay1.effect_cents) === -150000 && Number(pay1.balance_after_cents) === 50000, `payout receipt, fund balance 2000 - 1500 = ${Number(pay1.balance_after_cents) / 100} HTG`);
ok((await err(() => sol(`select sol_pay_request($1)`, [R1.id])))?.includes('wrong_status'), 'help is paid only once');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: pay1.id })))?.includes('aid_cannot_be_reversed'), 'a payout of help is never reversed');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: k1.id }))) == null, 'a mistaken contribution can be reversed while the fund holds the money');
const fb = (await q(`select coalesce(sum(effect_cents),0)::bigint b, count(*) filter (where fund_id is null and reverses_id = $2) lost from transactions where fund_id = $1 or reverses_id = $2`, [F1, k1.id]))[0];
ok(Number(fb.b) === 0 && Number(fb.lost) === 0, `the reversal stays inside the fund (balance ${Number(fb.b) / 100} HTG)`);
const R2 = (await sol(`select * from sol_submit_request($1,'maladi',haiti_today(),'Lopital',50000)`, [M.m.id]))[0];
await sol(`select sol_verify_request($1,'Papye lopital OFATMA')`, [R2.id]);
await sol(`select sol_vote($1,$2,true)`, [R2.id, M.p.id]); await sol(`select sol_vote($1,$2,true)`, [R2.id, M.s.id]);
ok((await err(() => sol(`select sol_pay_request($1)`, [R2.id])))?.includes('insufficient_balance'), 'no payout when the fund does not hold the money');
await sol(`select sol_contribute($1,$2)`, [F1, M.p.id]);
ok(!(await err(() => sol(`select sol_pay_request($1)`, [R2.id]))), 'payout works once the fund holds enough');
const R3 = (await sol(`select * from sol_submit_request($1,'deces',haiti_today(),'Lanmò papa l',20000)`, [M.t.id]))[0];
await sol(`select sol_verify_request($1,'Temwayaj vwazen')`, [R3.id]);
ok((await err(() => sol(`select sol_vote($1,$2,true)`, [R3.id, M.t.id])))?.includes('conflict_of_interest'), 'the person helped never votes on their own request');
const r3 = (await sol(`select * from sol_vote($1,$2,false,'Pa ase prèv')`, [R3.id, M.p.id]))[0];
ok(r3.status === 'rejected' && r3.decision_note === 'Pa ase prèv', 'rejected as soon as 2 approvals became impossible (2 voters, 1 refused)');
// committee too small for the rule
await sol(`insert into sol_funds (id, workspace_id, name, currency, contribution_cents, frequency, start_date, approvals_required, waiting_days) values ($1,$2,'Kès 2','HTG',10000,'weekly',haiti_today(),1,90)`, [F2, w1.id]);
const m2 = (await sol(`insert into sol_members (workspace_id, fund_id, client_id, role, joined_on) values ($1,$2,$3,'president',haiti_today()) returning *`, [w1.id, F2, C1]))[0];
ok((await err(() => sol(`select sol_submit_request($1,'deces',haiti_today(),'Lanmò',1000)`, [m2.id])))?.includes('waiting_period'), 'a new member waits the waiting period (karans) before asking for help');
// isolation between businesses
ok((await as(U2, () => q(`select count(*)::int n from sol_funds`)))[0].n === 0, 'another business sees none of these funds');
ok((await err(() => as(U2, () => q(`select sol_verify_request($1,'hack')`, [R2.id]))))?.match(/not_found|module_off/), 'another business cannot touch these requests');
ok((await err(() => as(U2, () => q(`insert into sol_votes (workspace_id, request_id, member_id, approve, created_by) values ($1,$2,$3,true,auth.uid())`, [w1.id, R3.id, M.p.id])))) != null, 'votes cannot be inserted directly');
ok((await err(() => as(U5, () => q(`select sol_contribute($1,$2)`, [F1, M.p.id]))))?.match(/module_off|workspace_readonly|no_workspace/), 'a business without the module cannot use it');
// closed fund
await sol(`update sol_funds set end_date = haiti_today() - 1 where id = $1`, [F1]);
ok((await err(() => sol(`select sol_contribute($1,$2)`, [F1, M.p.id])))?.includes('account_closed'), 'no contribution into a closed fund');
ok((await err(() => sol(`update sol_funds set end_date = null where id = $1`, [F1])))?.includes('account_closed'), 'a closed fund cannot be reopened');

console.log('\n== 19. the server enforces the module menu; proof photo path');
// U2 runs only Kes Solidarite (set in section 17)
const w2b = (await q(`select id from workspaces where business_name = 'Lakay Jean'`))[0];
ok((await err(() => as(U2, () => q(`insert into tikane_sessions (workspace_id, name, kind, base_cents, currency, deposits_target, frequency) values ($1,'Kanè','fixed',1000,'HTG',3,'daily')`, [w2b.id]))))?.includes('module_off'), 'a business without Ti Kane cannot open a Ti Kane');
ok((await err(() => as(U2, () => q(`insert into sabotay_groups (workspace_id, name, amount_cents, currency, frequency) values ($1,'Sòl',1000,'HTG','weekly')`, [w2b.id]))))?.includes('module_off'), 'a business without Sabotay cannot open a Sabotay');
ok(!(await err(() => as(U1, () => q(`insert into tikane_sessions (workspace_id, name, kind, base_cents, currency, deposits_target, frequency, start_date) values ($1,'Kanè 2','fixed',1000,'HTG',3,'daily',haiti_today())`, [w1.id])))), 'a business with Ti Kane still opens one');
const C5 = 'c1111111-0000-0000-0000-000000000005';
await sol(`insert into clients (id, workspace_id, name) values ($1,$2,'Pòl Lui')`, [C5, w1.id]);
const F3 = 'f1111111-0000-0000-0000-000000000003';
await sol(`insert into sol_funds (id, workspace_id, name, currency, contribution_cents, frequency, start_date, approvals_required) values ($1,$2,'Kès 3','HTG',10000,'monthly',haiti_today(),1)`, [F3, w1.id]);
await sol(`insert into sol_members (workspace_id, fund_id, client_id, role, joined_on) values ($1,$2,$3,'president',haiti_today())`, [w1.id, F3, C1]);
const m5 = (await sol(`insert into sol_members (workspace_id, fund_id, client_id, role, joined_on) values ($1,$2,$3,'member',haiti_today()) returning *`, [w1.id, F3, C5]))[0];
ok((await err(() => sol(`select sol_submit_request($1,'deces',haiti_today(),'Lanmò',1000,null,$2)`, [m5.id, w2b.id + '/photo-0001.jpg'])))?.includes('invalid_input'), 'a proof photo from another business folder is refused');
const withPhoto = (await sol(`select * from sol_submit_request($1,'deces',haiti_today(),'Lanmò',1000,'Akt desè',$2)`, [m5.id, w1.id + '/photo-0001.jpg']))[0];
ok(withPhoto.proof_path === w1.id + '/photo-0001.jpg', 'a request keeps its proof photo path');

console.log('\n== 20. Mikwo-kredi: schedule, repayments, penalties, reversal, cancel, write-off');
await as(U1, () => q(`select set_modules(array['tikane','sabotay','solidarite','kredi'])`));
const L = (sql, p = []) => as(U1, () => q(sql, p));
const mk = (id, o = {}) => L(`select * from loan_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
  [id, o.client ?? C3, o.guar ?? null, o.group ?? null, o.cur ?? 'HTG', o.p ?? 1000000, o.fee ?? 20000, o.rate ?? 300, o.method ?? 'declining', o.freq ?? 'monthly',
   o.n ?? 6, o.first ?? null, o.grace ?? 3, o.late ?? 25000, o.purpose ?? 'Machandiz', o.cap ?? null]);
const due = (await q(`select (haiti_today() + 30)::text d`))[0].d;
const LN1 = 'aa000000-0000-0000-0000-000000000001';
const ln = (await mk(LN1, { first: due }))[0];
const sch = await q(`select n, principal_cents::int p, interest_cents::int i from loan_installments where loan_id = $1 order by n`, [LN1]);
ok(JSON.stringify(sch.map((x) => [x.p, x.i])) === JSON.stringify([[154598, 30000], [159236, 25362], [164013, 20585], [168933, 15665], [174001, 10597], [179219, 5377]]),
  'declining schedule 10 000 HTG, 3 %/month, 6 months = 1 845.98 HTG per month (same as the app)');
ok(sch.reduce((a, x) => a + x.p, 0) === 1000000, 'the schedule repays exactly the amount lent');
const out = (await q(`select * from transactions where loan_id = $1 and type = 'loan_out'`, [LN1]))[0];
ok(Number(out.effect_cents) === -980000 && Number(out.fee_cents) === 20000 && Number(out.balance_after_cents) === 1107586, 'disbursement receipt: 10 000 lent, 200 opening fee, 9 800 handed over, 11 075.86 to repay');
ok((await err(() => mk('aa000000-0000-0000-0000-000000000002', { first: due, rate: 1100 })))?.includes('invalid_input'), 'a rate above 10 % per month is refused');
ok((await err(() => mk('aa000000-0000-0000-0000-000000000002', { first: due, fee: 200000 })))?.includes('invalid_input'), 'an opening fee above 10 % is refused');
ok((await err(() => mk('aa000000-0000-0000-0000-000000000002', { first: due, guar: C3 })))?.includes('invalid_guarantor'), 'a borrower cannot guarantee their own loan');
ok((await err(() => mk('aa000000-0000-0000-0000-000000000002', { first: '2020-01-01' })))?.includes('invalid_date'), 'the first due date cannot be in the past');
ok((await err(() => mk('aa000000-0000-0000-0000-000000000002', { first: due, n: 104, freq: 'monthly' })))?.includes('term_too_long'), 'a loan longer than 3 years is refused');
ok((await err(() => as(U2, () => q(`select loan_create($1,$2,null,null,'HTG',1000,0,100,'flat','weekly',4,haiti_today()+7,0,0,'',null)`, ['aa000000-0000-0000-0000-000000000003', C3])))) != null, 'a business without the module cannot lend');
ok((await err(() => L(`insert into loans (workspace_id, client_id, currency, principal_cents, rate_bp, method, frequency, installments, first_due, created_by) values ($1,$2,'HTG',1,0,'flat','weekly',1,haiti_today(),auth.uid())`, [w1.id, C3]))) != null, 'a loan cannot be written directly (no schedule bypass)');
// repayments
const REFP = 'ab000000-0000-0000-0000-000000000001';
const p1 = (await L(`select * from loan_pay($1, 20000, $2)`, [LN1, REFP]))[0];
const p1b = (await L(`select * from loan_pay($1, 20000, $2)`, [LN1, REFP]))[0];
ok(p1.id === p1b.id && Number(p1.loan_interest_cents) === 20000 && Number(p1.loan_principal_cents) === 0, 'a partial payment pays interest first; an offline replay counts once');
const p2 = (await L(`select * from loan_pay($1, 164598)`, [LN1]))[0];
ok(Number(p2.loan_interest_cents) === 10000 && Number(p2.loan_principal_cents) === 154598 && p2.progress_done === 1, 'the rest of installment 1 (interest then principal); installment 1 is now paid');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: p1.id })))?.includes('reverse_last_payment_first'), 'only the last repayment can be reversed');
ok(!(await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: p2.id }))), 'the last repayment can be reversed (mistake)');
ok(Number((await q(`select loan_remaining($1) r`, [LN1]))[0].r) === 1107586 - 20000, 'after the reversal the balance is back');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: out.id })))?.includes('cancel_loan_instead'), 'a disbursement is never reversed by hand');
ok((await err(() => L(`select loan_pay($1, 99999999)`, [LN1])))?.includes('above_balance'), 'a repayment above what is owed is refused');
// penalties: make installment 1 late (simulate time)
ok((await err(() => L(`select loan_add_penalty($1, 1)`, [LN1])))?.includes('not_late'), 'no penalty before the due date + grace days');
await q(`update loan_installments set due_date = haiti_today() - 10 where loan_id = $1 and n = 1`, [LN1]);
const pen = (await L(`select * from loan_add_penalty($1, 1)`, [LN1]))[0];
ok(Number(pen.amount_cents) === 25000, 'a late installment gets the fixed penalty of the loan (250 HTG)');
ok((await err(() => L(`select loan_add_penalty($1, 1)`, [LN1])))?.includes('already_penalized'), 'only one penalty per installment');
const p3 = (await L(`select * from loan_pay($1, 30000)`, [LN1]))[0];
ok(Number(p3.loan_penalty_cents) === 25000 && Number(p3.loan_interest_cents) === 5000, 'a repayment pays the penalty first');
const rest = Number((await q(`select loan_remaining($1) r`, [LN1]))[0].r);
const pAll = (await L(`select * from loan_pay($1, $2)`, [LN1, rest]))[0];
ok(Number(pAll.balance_after_cents) === 0 && (await q(`select status from loans where id = $1`, [LN1]))[0].status === 'paid', 'paying the whole balance closes the loan');
ok((await err(() => L(`select loan_pay($1, 100)`, [LN1])))?.includes('loan_closed'), 'no repayment on a closed loan');
const tot = (await q(`select coalesce(sum(loan_principal_cents),0)::bigint p, coalesce(sum(loan_interest_cents),0)::bigint i, coalesce(sum(loan_penalty_cents),0)::bigint pe from transactions t where loan_id = $1 and type = 'loan_in' and not exists (select 1 from transactions x where x.reverses_id = t.id)`, [LN1]))[0];
ok(Number(tot.p) === 1000000 && Number(tot.i) === 107586 && Number(tot.pe) === 25000, 'totals: principal 10 000 + interest 1 075.86 + penalty 250, nothing lost');
// flat method, cancel, write-off
const LN4 = 'aa000000-0000-0000-0000-000000000004';
await mk(LN4, { method: 'flat', freq: 'weekly', n: 4, p: 400000, fee: 0, rate: 260, first: due });
const fl = await q(`select interest_cents::int i, principal_cents::int p from loan_installments where loan_id = $1 order by n`, [LN4]);
ok(fl.every((x) => x.i === 2400 && x.p === 100000), 'flat: same interest on the first amount every week (4 000 HTG × 2.6 % × 12/52 = 24 HTG)');
ok((await err(() => L(`select loan_cancel($1, 'x')`, [LN4])))?.includes('reason_required'), 'cancelling needs a reason');
await L(`select loan_cancel($1, 'Erè nan montan an')`, [LN4]);
const net4 = (await q(`select sum(effect_cents)::bigint s from transactions where loan_id = $1`, [LN4]))[0];
ok(Number(net4.s) === 0 && (await q(`select status from loans where id = $1`, [LN4]))[0].status === 'cancelled', 'a cancelled loan gives the money back to the cash (net 0)');
const LN5 = 'aa000000-0000-0000-0000-000000000005';
await mk(LN5, { first: due, p: 100000, fee: 0 });
await L(`select loan_pay($1, 1000)`, [LN5]);
ok((await err(() => L(`select loan_cancel($1, 'Erè nan montan an')`, [LN5])))?.includes('loan_has_payments'), 'a loan with repayments cannot be cancelled');
ok((await err(() => L(`select loan_write_off($1, '')`, [LN5])))?.includes('reason_required'), 'a write-off needs a reason');
ok((await L(`select * from loan_write_off($1, 'Moun nan kite peyi a')`, [LN5]))[0].status === 'written_off', 'a write-off closes the loan as a loss');
ok((await as(U2, () => q(`select count(*)::int n from loans`)))[0].n === 0, 'another business sees none of these loans');
ok((await err(() => as(U2, () => q(`select loan_pay($1, 100)`, [LN5]))))?.includes('not_found'), 'another business cannot record a repayment');

console.log('\n== 21. Epay: savings accounts, deposits, withdrawals, monthly interest, closing');
await as(U1, () => q(`select set_modules(array['tikane','sabotay','solidarite','kredi','epay'])`));
const E = (sql, p = []) => as(U1, () => q(sql, p));
const SA1 = 'ea000000-0000-0000-0000-000000000001', SA2 = 'ea000000-0000-0000-0000-000000000002';
const a1 = (await E(`select * from sav_open($1,$2,'HTG',600,100000,'Epay lekòl')`, [SA1, C3]))[0];
ok(/^EP-\d{6}$/.test(a1.account_no), `the server gives the account number (${a1.account_no})`);
ok((await err(() => as(U2, () => q(`select sav_open($1,$2,'HTG',0,0)`, ['ea000000-0000-0000-0000-000000000009', C3])))) != null, 'a business without the module cannot open savings accounts');
ok((await err(() => E(`select sav_open($1,$2,'HTG',2500,0)`, ['ea000000-0000-0000-0000-000000000008', C3])))?.includes('invalid_input'), 'a yearly rate above 20 % is refused');
const SREF = 'eb000000-0000-0000-0000-000000000001';
const sd1 = (await E(`select * from sav_move($1,'sav_in',500000,$2)`, [SA1, SREF]))[0];
const sd1b = (await E(`select * from sav_move($1,'sav_in',500000,$2)`, [SA1, SREF]))[0];
ok(sd1.id === sd1b.id && Number(sd1.balance_after_cents) === 500000 && sd1.receipt_no.startsWith('BNK-'), 'deposit with a receipt; an offline replay counts once');
const sw1 = (await E(`select * from sav_move($1,'sav_out',200000)`, [SA1]))[0];
ok(Number(sw1.balance_after_cents) === 300000, 'withdrawal: 5 000 - 2 000 = 3 000 HTG');
ok((await err(() => E(`select sav_move($1,'sav_out',300001)`, [SA1])))?.includes('insufficient_balance'), 'never more than the balance');
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: sd1.id })))?.includes('balance_too_low'), 'a deposit cannot be reversed if the money already left');
ok(!(await err(() => rt({ p_type: 'reversal', p_client_id: C3, p_reverses_id: sw1.id }))), 'a mistaken withdrawal can be reversed');
ok(Number((await q(`select sav_balance($1) b`, [SA1]))[0].b) === 500000, 'balance back to 5 000 HTG after the reversal');
// interest of last month: account opened on day 1, 10 000 HTG on day 1, + 10 000 HTG on day 16
await E(`select sav_open($1,$2,'HTG',600,100000)`, [SA2, C4]);
const pm = (await q(`select to_char(haiti_month(now() - interval '1 month'), 'YYYY-MM') m`))[0].m;
await q(`update sav_accounts set opened_at = (($1 || '-01')::date)::timestamp at time zone 'America/Port-au-Prince' where id = $2`, [pm, SA2]);
const ins = (day, amt, no) => q(`insert into transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents, sav_account_id, occurred_at, created_by, receipt_seq, receipt_no, verify_code)
  values ($1,$2,'sav_in','HTG',$3,$3,0,$4, (($5 || '-' || $6)::date + time '12:00')::timestamp at time zone 'America/Port-au-Prince', $7, 900000 + $8::int, 'TEST-' || $8, 'ABCDEFGH')`, [w1.id, C4, amt, SA2, pm, day, U1, String(no)]);
await ins('01', 1000000, 1); await ins('16', 1000000, 2);
const pmDays = new Date(Number(pm.slice(0, 4)), Number(pm.slice(5, 7)), 0).getDate();
const avgExp = Math.round((15 * 1000000 + (pmDays - 15) * 2000000) / pmDays), intExp = Math.round(avgExp * 600 / 10000 * pmDays / 365);
ok((await err(() => E(`select sav_post_interest(to_char(haiti_month(now()), 'YYYY-MM'))`)))?.includes('month_not_finished'), 'interest only for a finished month');
const n1 = (await E(`select sav_post_interest($1) n`, [pm]))[0].n;
const ir = (await q(`select avg_cents::bigint a, amount_cents::bigint i from sav_interest where account_id = $1 and month = $2`, [SA2, pm]))[0];
ok(Number(ir.a) === avgExp && Number(ir.i) === intExp, `interest on the average daily balance: avg ${avgExp / 100} HTG x 6 % x ${pmDays}/365 = ${intExp / 100} HTG`);
ok((await E(`select sav_post_interest($1) n`, [pm]))[0].n === 0 && n1 >= 1, 'the same month is never credited twice');
const itx = (await q(`select * from transactions where sav_account_id = $1 and type = 'sav_int'`, [SA2]))[0];
ok((await err(() => rt({ p_type: 'reversal', p_client_id: C4, p_reverses_id: itx.id })))?.includes('interest_cannot_be_reversed'), 'credited interest is never reversed');
// minimum balance for interest
const SA3 = 'ea000000-0000-0000-0000-000000000003';
await E(`select sav_open($1,$2,'HTG',600,5000000)`, [SA3, C3]);
await q(`update sav_accounts set opened_at = (($1 || '-01')::date)::timestamp at time zone 'America/Port-au-Prince' where id = $2`, [pm, SA3]);
await q(`insert into transactions (workspace_id, client_id, type, currency, amount_cents, effect_cents, fee_cents, sav_account_id, occurred_at, created_by, receipt_seq, receipt_no, verify_code)
  values ($1,$2,'sav_in','HTG',100000,100000,0,$3, (($4 || '-02')::date + time '12:00')::timestamp at time zone 'America/Port-au-Prince', $5, 900003, 'TEST-3', 'ABCDEFGH')`, [w1.id, C3, SA3, pm, U1]);
await q(`delete from sav_interest where account_id = $1`, [SA3]);
await E(`select sav_post_interest($1)`, [pm]);
ok(Number((await q(`select amount_cents::bigint i from sav_interest where account_id = $1`, [SA3]))[0].i) === 0, 'no interest when the average is below the minimum of the account');
// closing
ok((await err(() => E(`select sav_close($1)`, [SA1])))?.includes('balance_not_zero'), 'an account with money cannot be closed');
await E(`select sav_move($1,'sav_out',500000)`, [SA1]);
ok((await E(`select * from sav_close($1)`, [SA1]))[0].status === 'closed', 'empty account closed');
ok((await err(() => E(`select sav_move($1,'sav_in',100)`, [SA1])))?.includes('account_closed'), 'a closed account is final');
ok((await as(U2, () => q(`select count(*)::int n from sav_accounts`)))[0].n === 0, 'another business sees none of these accounts');
ok((await err(() => as(U2, () => q(`select sav_move($1,'sav_in',100)`, [SA2]))))?.includes('not_found'), 'another business cannot deposit into them');
ok((await err(() => E(`insert into sav_accounts (workspace_id, client_id, account_no, currency, created_by) values ($1,$2,'EP-999999','HTG',auth.uid())`, [w1.id, C3]))) != null, 'an account cannot be written directly');

console.log('\n== 22. Ledger reconciliation (fund-admin gl-recon + roll-forward) over EVERY transaction written above');
// gl-recon: every money line belongs to exactly one sub-ledger (no "GL only" line)
const orphan = (await q(`select count(*)::int n from transactions t where num_nonnulls(t.session_id, t.group_id, t.fund_id, t.loan_id, t.sav_account_id) <> 1`))[0].n;
ok(orphan === 0, `every transaction (reversals included) sits in exactly one sub-ledger (${orphan} break)`);
// a reversal mirrors its original exactly: same sub-ledger, same currency, opposite effect, same client
const badRev = (await q(`select count(*)::int n from transactions r join transactions o on o.id = r.reverses_id
  where r.type = 'reversal' and (r.effect_cents <> -o.effect_cents or r.currency <> o.currency or r.client_id <> o.client_id
    or r.session_id is distinct from o.session_id or r.group_id is distinct from o.group_id or r.fund_id is distinct from o.fund_id
    or r.loan_id is distinct from o.loan_id or r.sav_account_id is distinct from o.sav_account_id)`))[0].n;
ok(badRev === 0, `reversals mirror their original line (${badRev} break)`);
ok((await q(`select count(*)::int n from (select reverses_id from transactions where reverses_id is not null group by 1 having count(*) > 1) x`))[0].n === 0, 'no line is reversed twice');
// balance after each line = running sum of its sub-ledger, in posting order (Kès, Epay, Ti Kane per member, Sabotay per group)
const runBreaks = (await q(`with t as (select *, coalesce(fund_id::text, sav_account_id::text, session_id::text || client_id::text, group_id::text) k from transactions
    where loan_id is null and balance_after_cents is not null and receipt_no not like 'TEST-%' and type <> 'sav_int')
  select count(*)::int n from (select balance_after_cents b, sum(effect_cents) over (partition by k order by receipt_seq) s from t) x where b <> s`))[0].n;
ok(runBreaks === 0, `printed "balance after" equals the running ledger on every receipt (${runBreaks} break)`);
// roll-forward per Kès: contributions - help paid ± corrections = balance; each paid request has exactly one payout of the approved amount
const solRf = (await q(`select count(*)::int n from sol_funds f where
  (select coalesce(sum(amount_cents) filter (where type = 'sol_in'), 0) - coalesce(sum(amount_cents) filter (where type = 'sol_aid'), 0) + coalesce(sum(effect_cents) filter (where type = 'reversal'), 0) from transactions where fund_id = f.id)
  <> (select coalesce(sum(effect_cents), 0) from transactions where fund_id = f.id)`))[0].n;
ok(solRf === 0, 'Kès roll-forward foots: contributions - help paid ± reversals = balance');
ok((await q(`select count(*)::int n from sol_requests r where r.status = 'paid' and (select count(*) from transactions t where t.sol_request_id = r.id and t.type = 'sol_aid' and t.amount_cents = r.amount_approved_cents) <> 1`))[0].n === 0, 'each paid help request ties to exactly one payout of the approved amount');
// roll-forward per Epay account: deposits + interest - withdrawals ± reversals = balance >= 0; interest register = interest lines
const savRf = (await q(`select count(*)::int n from sav_accounts a where sav_balance(a.id) < 0 or
  (select coalesce(sum(amount_cents) filter (where type in ('sav_in','sav_int')), 0) - coalesce(sum(amount_cents) filter (where type = 'sav_out'), 0) + coalesce(sum(effect_cents) filter (where type = 'reversal'), 0) from transactions where sav_account_id = a.id) <> sav_balance(a.id)`))[0].n;
ok(savRf === 0, 'Epay roll-forward foots for every account and no balance is negative');
ok((await q(`select count(*)::int n from sav_interest i where i.amount_cents > 0 and not exists (select 1 from transactions t where t.id = i.tx_id and t.type = 'sav_int' and t.amount_cents = i.amount_cents)`))[0].n === 0, 'interest register ties to the interest lines');
// roll-forward per loan: principal lent = principal repaid + principal outstanding; a paid loan owes nothing; repayment splits add up
const lnSplit = (await q(`select count(*)::int n from transactions where type = 'loan_in' and loan_principal_cents + loan_interest_cents + loan_penalty_cents <> amount_cents`))[0].n;
ok(lnSplit === 0, 'every repayment = its principal + interest + penalty parts');
ok((await q(`select count(*)::int n from loans l where (select sum(principal_cents) from loan_installments where loan_id = l.id) <> l.principal_cents`))[0].n === 0, 'every schedule repays exactly the principal lent');
ok((await q(`select count(*)::int n from loans l where l.status = 'paid' and loan_remaining(l.id) <> 0`))[0].n === 0, 'paid loans owe nothing');
ok((await q(`select count(*)::int n from loans l where (select principal from loan_paid(l.id)) > l.principal_cents`))[0].n === 0, 'no loan was repaid above its principal');

console.log('\n== 23. Plan Pro: 3 modules for 450 HTG');
const pro = (await q(`select price_htg, max_modules from plans where code = 'pro'`))[0];
ok(pro && pro.price_htg === 450 && pro.max_modules === 3, 'Pro plan exists: 450 HTG, 3 modules');
const U8 = '88888888-8888-8888-8888-888888888888'; await q(`insert into auth.users values ($1)`, [U8]);
const w8 = (await as(U8, () => q(`select * from create_workspace('Biznis Pro')`)))[0];
await q(`update workspaces set plan = 'pro', plan_expires_at = now() + interval '30 days' where id = $1`, [w8.id]);
ok(!(await err(() => as(U8, () => q(`select set_modules(array['tikane','kredi','epay'])`)))), 'Pro chooses 3 modules');
ok((await err(() => as(U8, () => q(`select set_modules(array['tikane','kredi','epay','sabotay'])`))))?.includes('modules_limit'), 'Pro cannot take a 4th module (Plus has them all)');
ok(!(await err(() => as(ADM, () => q(`select admin_update_workspace($1,'pro',now() + interval '30 days',null,false)`, [w8.id])))), 'the admin can put a business on Pro');
const pp8 = (await as(U8, () => q(`select id::text || '/proof-pro1.jpg' p from workspaces where owner_id = auth.uid()`)))[0].p;
const prp = (await as(U8, () => q(`select * from submit_payment('pro',1,'moncash','37008888','PRO001',$1)`, [pp8])))[0];
ok(prp.plan === 'pro' && prp.amount_htg === 450, 'a business can pay the Pro plan (450 HTG)');

console.log('\n== 24. Kes Ekonomi (goal savings) + Binance QR');
const U9 = '99999999-9999-9999-9999-999999999999'; await q(`insert into auth.users values ($1)`, [U9]);
const w9 = (await as(U9, () => q(`select * from create_workspace('Kes Lakay')`)))[0];
ok(!(await err(() => as(U9, () => q(`select set_modules(array['ekonomi'])`)))), 'a new business (trial) can choose Kes Ekonomi');
const C9 = 'c9999999-0000-0000-0000-000000000001';
await as(U9, () => q(`insert into clients (id, workspace_id, name) values ($1, $2, 'Mari Jo')`, [C9, w9.id]));
const EK = (sql, p) => as(U9, () => q(sql, p));
const EG1 = 'eb000000-0000-0000-0000-000000000001', EG2 = 'eb000000-0000-0000-0000-000000000002';
const EG0 = 'eb000000-0000-0000-0000-0000000000a0', EG00 = 'eb000000-0000-0000-0000-0000000000a1';
ok(!(await err(() => EK(`select eko_open($1,$2,'HTG','Premye',1000,null,null,null,false,0,0,'')`, [EG0, C9]))), 'trial: first goal accepted');
ok(!(await err(() => EK(`select eko_open($1,$2,'HTG','Premye',1000,null,null,null,false,0,0,'')`, [EG0, C9]))), 'trial: replaying the same goal is fine');
ok((await err(() => EK(`select eko_open($1,$2,'HTG','Dezyem',1000,null,null,null,false,0,0,'')`, [EG00, C9])))?.includes('trial_one_each'), 'trial: only one item of each module');
ok((await err(() => EK(`select sav_open($1,$2,'HTG',0,0)`, ['eb000000-0000-0000-0000-000000000003', C9])))?.includes('module_off'), 'Kes Ekonomi alone does not open Epay accounts');
ok((await err(() => as(U9, () => q(`select set_modules(array['tikane'])`))))?.includes('module_has_data'), 'a module that holds data cannot be removed or swapped');
ok((await as(U9, () => q(`select my_used_modules() m`)))[0].m.join() === 'ekonomi', 'the app learns which modules hold data');
await q(`update workspaces set plan = 'basic', plan_expires_at = now() + interval '30 days' where id = $1`, [w9.id]);
ok((await err(() => as(U9, () => q(`select set_modules(array['ekonomi','epay'])`))))?.includes('modules_limit'), 'Basic cannot add a second module (pay for Pro / Plus)');
await q(`update workspaces set plan = 'plus' where id = $1`, [w9.id]);
ok(!(await err(() => as(U9, () => q(`select set_modules(array['ekonomi','epay','kredi'])`)))), 'Plus adds modules next to the one in use');
const g1 = (await EK(`select * from eko_open($1,$2,'HTG','Lekol timoun yo',1000000,(haiti_today() + 60),'weekly',50000,true,0,0,'')`, [EG1, C9]))[0];
ok(/^EK-[0-9]{6}$/.test(g1.account_no) && g1.kind === 'goal' && g1.locked, `a goal account gets an EK- number (${g1.account_no}), locked until its date`);
ok((await err(() => EK(`select eko_open($1,$2,'HTG','X',1000,null,null,null,false,0,0,'')`, [EG2, C9])))?.includes('invalid_input'), 'a goal needs a name');
ok((await err(() => EK(`select eko_open($1,$2,'HTG','Kay',1000,null,null,null,true,0,0,'')`, [EG2, C9])))?.includes('invalid_date'), 'a locked goal needs a target date');
ok((await err(() => as(U2, () => q(`select eko_open($1,$2,'HTG','Kay',1000,null,null,null,false,0,0,'')`, [EG2, C9])))) != null, 'another business cannot open a goal for my client');
await EK(`select sav_move($1,'sav_in',300000)`, [EG1]);
ok((await err(() => EK(`select sav_move($1,'sav_out',1000)`, [EG1])))?.includes('goal_locked'), 'no withdrawal from a locked goal before the target');
ok((await err(() => EK(`select eko_unlock($1,'non')`, [EG1])))?.includes('reason_required'), 'an early unlock needs a written reason');
const u1 = (await EK(`select * from eko_unlock($1,'Maladi nan fanmi an')`, [EG1]))[0];
ok(!u1.locked && u1.unlock_note === 'Maladi nan fanmi an', 'early unlock is recorded with its reason');
ok(!(await err(() => EK(`select sav_move($1,'sav_out',1000)`, [EG1]))), 'after unlock the client can withdraw');
const g2 = (await EK(`select * from eko_open($1,$2,'HTG','Machandiz',200000,(haiti_today() + 30),null,null,true,0,0,'')`, [EG2, C9]))[0];
await EK(`select sav_move($1,'sav_in',200000)`, [EG2]);
ok(!(await err(() => EK(`select sav_move($1,'sav_out',200000)`, [EG2]))), 'a goal reached (target amount) can be withdrawn');
ok((await err(() => as(U1, () => q(`select admin_set_payment_qr('binance','binance/qr-1.png')`)))) != null, 'only the admin publishes a QR code');
ok(!(await err(() => as(ADM, () => q(`select admin_set_payment_qr('binance','binance/qr-1.png')`)))), 'the admin publishes the Binance QR code');
ok((await err(() => as(ADM, () => q(`select admin_set_payment_qr('binance','../x.png')`))))?.includes('invalid_input'), 'QR path tricks are refused');
ok(!(await err(() => as(ADM, () => q(`select admin_set_payment_method('binance','','',true,'','pay_id','')`)))), 'Binance can be published with only a QR code (no name shown)');

console.log('\n== 24b. Personal page shows every service of the client');
await q(`update workspaces set plan = 'plus', plan_expires_at = now() + interval '30 days' where id = $1`, [w9.id]);
const tk9 = (await as(U9, () => q(`select create_participant_link($1, 30) t`, [C9])))[0].t;
const pp9 = (await as(null, () => q(`select participant_portal($1) j`, [tk9])))[0].j;
ok(Array.isArray(pp9?.loans) && Array.isArray(pp9?.funds) && Array.isArray(pp9?.savings), 'the personal page lists loans, funds and savings');
ok(pp9.savings.some((s) => s.kind === 'goal' && s.goal_name && s.target_cents > 0), `the client sees their Kes Ekonomi goal (${pp9.savings.length} account(s))`);
ok(pp9.savings.every((s) => typeof s.balance_cents !== 'undefined'), 'each account shows its balance');

console.log('\n== 24c. Business logo');
ok(!(await err(() => as(U9, () => q(`update workspaces set logo_path = $1 where id = $2`, [`${w9.id}/logo-abc123.png`, w9.id])))), 'a business sets its own logo');
ok((await err(() => as(U9, () => q(`update workspaces set logo_path = $1 where id = $2`, ['11111111-1111-1111-1111-111111111111/logo-abc123.png', w9.id])))) != null, 'a logo path outside its own folder is refused');
ok((await as(null, () => q(`select participant_portal($1) j`, [tk9])))[0].j.logo === `${w9.id}/logo-abc123.png`, 'the client page carries the business logo');

ok((await err(() => as(null, () => q(`select verify_receipt('BNK-x', 'y')`)))) != null, 'checking a receipt needs an account (anonymous refused)');

console.log('\n== 24d. Admin edits every advantage of a plan');
const plArgs = (feat, extra = {}) => ['pro', 'Pro', 450, 4, 4, true, true, extra.mods ?? 3, JSON.stringify(feat), JSON.stringify(extra.tag ?? { ht: 'Pou biznis k ap grandi' }), true];
const plSql = `select admin_update_plan_full($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)`;
ok(!(await err(() => as(ADM, () => q(plSql, plArgs({ ht: ['3 sèvis', 'Rapò PDF'], fr: ['3 services'] }))))), 'the admin saves the advantages of a plan');
const plRow = (await q(`select features, tagline, recommended, max_modules from plans where code = 'pro'`))[0];
ok(plRow.features.ht.length === 2 && plRow.recommended === true && plRow.max_modules === 3 && plRow.tagline.ht, 'advantages, tagline, badge and services are stored');
ok((await err(() => as(U9, () => q(plSql, plArgs({ ht: ['x'] })))))?.includes('forbidden'), 'a business cannot edit plans');
ok((await err(() => as(ADM, () => q(plSql, plArgs({ de: ['x'] })))))?.includes('invalid_input'), 'unknown language refused');
ok((await err(() => as(ADM, () => q(plSql, plArgs({ ht: Array(13).fill('x') })))))?.includes('invalid_input'), 'at most 12 advantages');
ok((await err(() => as(ADM, () => q(plSql, plArgs({ ht: ['ok'] }, { mods: 9 })))))?.includes('invalid_input'), 'services between 1 and 6');

console.log('\n== 25. Thank-you survey');
ok(!(await err(() => as(U9, () => q(`select submit_feedback('goal_reached','g1',5,9,'Bon app','ht')`)))), 'a business answers the survey');
ok(!(await err(() => as(U9, () => q(`select submit_feedback('goal_reached','g1',1,0,'spam','ht')`)))), 'answering twice for the same cycle is ignored (no error)');
ok((await q(`select count(*)::int n from feedback where ref_key = 'g1'`))[0].n === 1, 'one answer per cycle');
ok((await err(() => as(U9, () => q(`select submit_feedback('goal_reached','g2',7,9,'','ht')`))))?.includes('invalid_input'), 'stars are 1 to 5');
ok((await err(() => as(null, () => q(`select submit_feedback('manual','x',5,9,'','ht')`)))) != null, 'anonymous cannot answer as a business');
ok((await err(() => as(null, () => q(`select submit_client_feedback($1,'client_tikane','x',5,9,'','ht')`, ['f'.repeat(64)]))))?.includes('not_found'), 'a client answers only with a real personal link');
ok((await as(U9, () => q(`select count(*)::int n from feedback`)))[0].n === 0, 'a business cannot read the answers');
ok((await err(() => as(U9, () => q(`select * from admin_feedback()`)))) != null, 'only admins read the survey');
ok((await as(ADM, () => q(`select * from admin_feedback()`))).length === 1, 'the admin reads the answers');

console.log('\n== 26. Limits inside each module, per plan (open items, null = no limit)');
const caps = Object.fromEntries((await q(`select code, max_sol_funds, max_loans, max_epay, max_goals from plans`)).map((r) => [r.code, r]));
ok(caps.basic.max_loans === 15 && caps.pro.max_loans === 50 && caps.plus.max_loans === 200 && caps.basic.max_sol_funds === 1 && caps.plus.max_epay === 400, 'every plan has its module limits, growing with the plan');
ok((await err(() => as(U8, () => q(`select admin_set_plan_caps('pro',3,2,2,2)`)))) != null, 'a business cannot change the limits');
ok(!(await err(() => as(ADM, () => q(`select admin_set_plan_caps('pro',3,2,2,2)`)))), 'the admin sets the limits of a plan');
const C8 = 'c8888888-0000-0000-0000-000000000001';
await as(U8, () => q(`insert into clients (id, workspace_id, name) values ($1, $2, 'Jak')`, [C8, w8.id]));
const lc8 = (id) => as(U8, () => q(`select loan_create($1,$2,null,null,'HTG',100000,0,100,'flat','monthly',3,haiti_today()+30,3,0,'',null)`, [id, C8]));
ok(!(await err(() => lc8('ab000000-0000-0000-0000-000000000001'))) && !(await err(() => lc8('ab000000-0000-0000-0000-000000000002'))), 'Pro (limit 2): two running loans accepted');
ok((await err(() => lc8('ab000000-0000-0000-0000-000000000003')))?.includes('plan_limit'), 'the third running loan is refused: plan_limit');
const so8 = (id) => as(U8, () => q(`select sav_open($1,$2,'HTG',0,0)`, [id, C8]));
ok(!(await err(() => so8('ac000000-0000-0000-0000-000000000001'))) && !(await err(() => so8('ac000000-0000-0000-0000-000000000002'))), 'two Epay accounts accepted');
ok((await err(() => so8('ac000000-0000-0000-0000-000000000003')))?.includes('plan_limit'), 'the third open Epay account is refused');
await q(`update loans set status = 'paid' where id = 'ab000000-0000-0000-0000-000000000001'`);
ok(!(await err(() => lc8('ab000000-0000-0000-0000-000000000004'))), 'a repaid loan frees its place');
ok(!(await err(() => as(ADM, () => q(`select admin_set_plan_caps('pro',null,null,null,null)`)))), 'the admin can remove a limit (null)');
ok(!(await err(() => lc8('ab000000-0000-0000-0000-000000000005'))), 'no limit: more loans accepted');
// Kès: closing then reopening a fund must not get around the limit
await as(ADM, () => q(`select admin_set_plan_caps('pro',1,50,100,100)`));
await as(U8, () => q(`select set_modules(array['solidarite','kredi','epay'])`));
const kf = (id) => as(U8, () => q(`insert into sol_funds (id, workspace_id, name, currency, contribution_cents, frequency, start_date) values ($1,$2,'Kès','HTG',10000,'monthly',haiti_today())`, [id, w8.id]));
const KA = 'ad000000-0000-0000-0000-000000000001', KB = 'ad000000-0000-0000-0000-000000000002';
ok(!(await err(() => kf(KA))), 'Pro (limit 1): first Kès accepted');
ok((await err(() => kf(KB)))?.includes('plan_limit'), 'second open Kès refused');
await as(U8, () => q(`update sol_funds set end_date = haiti_today() - 1 where id = $1`, [KA]));
ok(!(await err(() => kf(KB))), 'after closing the first Kès, a new one can open');
const reo = await err(() => as(U8, () => q(`update sol_funds set end_date = null where id = $1`, [KA])));
ok(/plan_limit|account_closed/.test(reo ?? ''), 'a closed Kès cannot be reopened to get around the limit');
await as(ADM, () => q(`select admin_set_plan_caps('pro',3,50,100,100)`));

ok((await q(`select count(*)::int n from pg_indexes where indexname = 'tx_one_reversal'`))[0].n === 1, 'the database itself allows only one reversal per transaction');
ok((await q(`select count(*)::int n from (select reverses_id from transactions where reverses_id is not null group by 1 having count(*) > 1) d`))[0].n === 0, 'no transaction was reversed twice');

console.log('\n== 26b. MonCash / NatCash: the photo is the proof (no transaction ID)');
const pp8b = (await as(U8, () => q(`select id::text || '/proof-photo-only.jpg' p from workspaces where owner_id = auth.uid()`)))[0].p;
const pr8b = await as(U8, () => q(`select * from submit_payment('pro',1,'moncash','37008888','',$1)`, [pp8b]));
ok(pr8b[0]?.transaction_ref?.startsWith('FOTO-'), 'a MonCash payment with only the photo is accepted (reference FOTO-…)');
ok((await err(() => as(U8, () => q(`select * from submit_payment('pro',1,'moncash','37008888','',$1)`, [pp8b]))))?.includes('duplicate_reference'), 'the same photo cannot be sent for a second payment');

console.log('\n== 27. Social network links (admin sets them, everyone reads them)');
const setSoc = (uid, j) => as(uid, () => q(`select admin_set_social_links($1::jsonb)`, [JSON.stringify(j)]));
ok(!(await err(() => setSoc(ADM, { facebook: ' https://facebook.com/biznimerik ', instagram: '', tiktok: 'https://www.tiktok.com/@biznimerik' }))), 'the admin saves the links (empty ones dropped, spaces trimmed)');
const soc = (await as(null, () => q(`select social_links from app_settings`)))[0].social_links;
ok(soc.facebook === 'https://facebook.com/biznimerik' && !!soc.tiktok && !('instagram' in soc), 'anyone reads the saved links');
ok((await err(() => setSoc(ADM, { facebook: 'javascript:alert(1)' })))?.includes('invalid_input'), 'only https links are accepted');
ok((await err(() => setSoc(ADM, { myspace: 'https://myspace.com/x' })))?.includes('invalid_input'), 'unknown networks are refused');
ok((await err(() => setSoc(U8, {}))) != null, 'a business cannot change the links');

console.log('\n== 28. Team members and role separation');
const UA = 'aa000000-0000-0000-0000-0000000000a1', UB = 'aa000000-0000-0000-0000-0000000000b2', UV = 'aa000000-0000-0000-0000-0000000000c3', UX = 'aa000000-0000-0000-0000-0000000000d4';
await q(`insert into auth.users (id, email) values ($1,'manager@x.ht'),($2,'agent@x.ht'),($3,'viewer@x.ht'),($4,'stranger@x.ht')`, [UB, UA, UV, UX]);
const ownerWs = (await q(`select w.id, w.plan from workspaces w where w.owner_id = $1`, [U8]))[0];
const maxU0 = (await q(`select max_users from plans where code = $1`, [ownerWs.plan]))[0].max_users;
const seats = async () => (await as(U8, () => q(`select team_list() j`)))[0].j;
const inviteAs = (uid, role, name) => as(uid, () => q(`select team_invite($1,$2) c`, [role, name]));
ok((await err(() => inviteAs(U8, 'owner', 'X')))?.includes('invalid_input'), 'nobody can be invited as a second owner');
await q(`update plans set max_users = 4 where code = $1`, [ownerWs.plan]);
const cM = (await inviteAs(U8, 'manager', 'Jeran Pòl'))[0].c, cA = (await inviteAs(U8, 'agent', 'Ajan Rita'))[0].c, cV = (await inviteAs(U8, 'viewer', 'Kontab'))[0].c;
ok(/^[A-Z2-9]{8}$/.test(cM) && cM !== cA, 'the owner gets a one-time 8-character code per invite');
ok((await err(() => inviteAs(U8, 'agent', 'Twòp')))?.includes('plan_limit'), 'the plan limit counts the owner, the members and the open codes');
ok((await q(`select count(*)::int n from workspace_invites where code_hash = $1`, [cM]))[0].n === 0, 'the code itself is never stored, only its hash');
ok((await err(() => as(UA, () => q(`select team_invite('agent','X')`))))?.includes('role_forbidden'), 'only an owner can invite');
await as(UB, () => q(`select team_join($1)`, [cM.toLowerCase().slice(0, 4) + '-' + cM.slice(4)]));
await as(UA, () => q(`select team_join($1)`, [cA]));
await as(UV, () => q(`select team_join($1)`, [cV]));
ok((await err(() => as(UX, () => q(`select team_join($1)`, [cA]))))?.includes('invite_invalid'), 'a code works only once');
ok((await err(() => as(U2, () => q(`select team_join('ZZZZ9999')`))))?.match(/already_owner|invite_invalid/), 'a business owner cannot join another business');
ok((await err(() => as(UA, () => q(`select * from create_workspace('Biznis pa m')`))))?.includes('already_member'), 'a team member cannot open a second business');
ok((await as(UA, () => q(`select my_workspace_id() w, my_role() r`)))[0].r === 'agent' && (await as(UA, () => q(`select my_workspace_id() w`)))[0].w === ownerWs.id, 'members work inside the owner\'s business with their role');
ok((await as(UX, () => q(`select count(*)::int n from workspaces`)))[0].n === 0, 'a stranger still sees no business');
ok((await as(UA, () => q(`select count(*)::int n from clients`)))[0].n === (await as(U8, () => q(`select count(*)::int n from clients`)))[0].n, 'members read the business data like the owner');
const tl = await seats();
ok(tl.used === 4 && tl.members.length === 3 && tl.invites.length === 0, 'the team page lists owner + 3 members, no open code');
// agent: money in yes, money out no
const CA = 'aa111111-0000-0000-0000-000000000001';
ok(!(await err(() => as(UA, () => q(`insert into clients (id, workspace_id, name) values ($1,$2,'Kliyan ajan')`, [CA, ownerWs.id])))), 'an agent adds a client');
const ep = (await as(U8, () => q(`select * from sav_open(gen_random_uuid(), $1, 'HTG', 0, 0, '')`, [CA])))[0];
ok(!(await err(() => as(UA, () => q(`select sav_move($1,'sav_in',5000,gen_random_uuid(),now(),'')`, [ep.id])))), 'an agent records a deposit (money in)');
ok((await err(() => as(UA, () => q(`select sav_move($1,'sav_out',1000,gen_random_uuid(),now(),'')`, [ep.id]))))?.includes('role_forbidden'), 'an agent cannot pay money out');
const dep = (await q(`select id from transactions where sav_account_id = $1 and type = 'sav_in' limit 1`, [ep.id]))[0].id;
ok((await err(() => as(UA, () => q(`select record_transaction('reversal', $1, null, null, null, 0, 'erè', gen_random_uuid(), now(), $2)`, [CA, dep]))))?.match(/role_forbidden|invalid/), 'an agent cannot reverse a transaction');
ok((await err(() => as(UA, () => q(`select sav_close($1)`, [ep.id]))))?.match(/role_forbidden|balance_not_zero/), 'an agent cannot close an account');
const kesErr = await err(() => as(UA, () => q(`update sol_funds set name = 'Chanje' where id = $1`, [KB])));
ok(kesErr?.includes('role_forbidden'), 'an agent cannot change the rules of a Kès (' + kesErr + ')');
ok(!(await err(() => as(UB, () => q(`select sav_move($1,'sav_out',1000,gen_random_uuid(),now(),'')`, [ep.id])))), 'a manager pays money out');
// viewer: reads, never writes
ok((await as(UV, () => q(`select count(*)::int n from transactions where sav_account_id = $1`, [ep.id])))[0].n === 2, 'a viewer reads the ledger');
ok((await err(() => as(UV, () => q(`insert into clients (workspace_id, name) values ($1,'Oditè')`, [ownerWs.id])))) != null, 'a viewer cannot add a client');
ok((await err(() => as(UV, () => q(`select sav_move($1,'sav_in',100,gen_random_uuid(),now(),'')`, [ep.id])))) != null, 'a viewer cannot record money');
// owner-only
ok((await err(() => as(UB, () => q(`select submit_payment('pro',1,'moncash','37008888','',$1)`, [ownerWs.id + '/x-team.jpg']))))?.includes('role_forbidden'), 'only the owner pays for the plan');
ok((await err(() => as(UB, () => q(`update workspaces set business_name = 'Pa m' where id = $1`, [ownerWs.id])))) != null || (await q(`select business_name from workspaces where id = $1`, [ownerWs.id]))[0].business_name !== 'Pa m', 'a manager cannot change the business profile');
ok((await err(() => as(UB, () => q(`select set_modules(array['epay'])`)))) != null, 'a manager cannot change the modules');
ok((await err(() => as(UB, () => q(`select team_remove($1)`, [tl.members[1].id])))) != null, 'a manager cannot remove a member');
const mA = tl.members.find((m) => m.role === 'agent');
await as(U8, () => q(`select team_set_role($1,'viewer')`, [mA.id]));
ok((await as(UA, () => q(`select my_role() r`)))[0].r === 'viewer', 'the owner changes a role');
await as(U8, () => q(`select team_remove($1)`, [mA.id]));
ok((await as(UA, () => q(`select my_workspace_id() w`)))[0].w === null, 'a removed member loses access at once');
ok((await q(`select count(*)::int n from audit_log where entity = 'workspace_members'`))[0].n >= 5, 'every team change is in the journal');
const cOld = (await inviteAs(U8, 'agent', 'Ansyen'))[0].c;
await q(`update workspace_invites set expires_at = now() - interval '1 minute' where used_at is null`);
ok((await err(() => as(UX, () => q(`select team_join($1)`, [cOld]))))?.includes('invite_invalid'), 'an expired code is refused');
await q(`update plans set max_users = $2 where code = $1`, [ownerWs.plan, maxU0]);

console.log('\n== 29. Mailbox: admin <-> business, team, business <-> client');
const send = (uid, ch, client, body) => as(uid, () => q(`select * from msg_send($1,$2,$3)`, [ch, client, body]));
ok(!(await err(() => send(U8, 'team', null, 'Bonjou ekip la'))), 'the owner writes to the team');
ok(!(await err(() => send(UB, 'team', null, 'Mwen la'))), 'a manager writes to the team');
ok(!(await err(() => send(UV, 'team', null, 'Wi'))), 'a viewer can talk to the team');
ok((await err(() => send(UV, 'client', CA, 'Bonjou')))?.includes('role_forbidden'), 'a viewer cannot write to a client');
ok(!(await err(() => send(UB, 'admin', null, 'Mwen bezwen èd'))), 'a manager writes to Biznis Nimerik');
ok((await err(() => send(U8, 'client', C9, 'Pa kliyan m')))?.includes('not_found'), 'a business cannot write to another business\'s client');
ok((await as(UB, () => q(`select sender_name from messages where channel = 'team' and sender_user = $1`, [UB])))[0]?.sender_name === 'Jeran Pòl', 'a member signs with their name');
ok((await as(U2, () => q(`select count(*)::int n from messages where workspace_id = $1`, [ownerWs.id])))[0].n === 0, 'another business reads none of these messages');
ok((await err(() => as(U8, () => q(`insert into messages (workspace_id, channel, sender_kind, sender_name, body) values ($1,'admin','admin','Biznis Nimerik','Fo')`, [ownerWs.id])))) != null, 'nobody can fake a message from Biznis Nimerik');
ok(!(await err(() => as(ADM, () => q(`select admin_msg_send($1,'Plan ou a ap fini')`, [ownerWs.id])))), 'the admin writes to a business');
ok((await err(() => as(U8, () => q(`select admin_msg_send($1,'x')`, [ownerWs.id])))) != null, 'a business cannot use the admin sender');
const inbox = (await as(ADM, () => q(`select admin_inbox() j`)))[0].j;
ok(inbox.some((x) => x.ws === ownerWs.id), 'the admin inbox lists the conversation');
ok((await as(ADM, () => q(`select count(*)::int n from messages where channel = 'team'`)))[0].n === 0 || (await as(ADM, () => q(`select count(*)::int n from messages where channel = 'team' and workspace_id = $1`, [ownerWs.id])))[0].n === 0, 'the admin does not read the team conversations');
// client side, from their personal link
ok(!(await err(() => send(U9, 'client', C9, 'Bonjou, kotizasyon ou rive'))), 'a business writes to its client');
ok(!(await err(() => as(null, () => q(`select portal_send($1,'Mèsi anpil')`, [tk9])))), 'the client answers from their personal page');
const pmsg = (await as(null, () => q(`select portal_messages($1) j`, [tk9])))[0].j;
ok(pmsg.length === 2 && pmsg[1].mine && !pmsg[0].mine, 'the client sees the conversation');
ok((await err(() => as(null, () => q(`select portal_messages($1)`, ['x'.repeat(64)])))) != null, 'a wrong link reads nothing');
ok((await err(() => as(null, () => q(`select * from messages`)))) != null || (await as(null, () => q(`select count(*)::int n from messages`)))[0]?.n === 0, 'anonymous cannot read messages');
// push subscriptions
ok(!(await err(() => as(UA, () => q(`select push_subscribe('https://fcm.googleapis.com/fcm/send/abc','${'k'.repeat(40)}','${'a'.repeat(16)}')`)))), 'a user subscribes this phone to push');
ok((await err(() => as(UA, () => q(`select push_subscribe('http://evil/x','${'k'.repeat(40)}','${'a'.repeat(16)}')`)))) != null, 'only https push services');
ok((await err(() => as(UA, () => q(`select push_subscribe('https://evil.example/x','${'k'.repeat(40)}','${'a'.repeat(16)}')`)))) != null, 'only real browser push services (no server-side request to any address)');
ok((await err(() => as(null, () => q(`select portal_push_subscribe($1,'https://fcm.googleapis.com/fcm/send/c2','${'k'.repeat(40)}','${'a'.repeat(16)}','https://evil.example/')`, [tk9])))) != null, 'a notification only ever opens BN Kapital');
ok((await err(() => as(UA, () => q(`select * from push_subs`)))) != null, 'subscriptions are never readable by users');
ok(!(await err(() => as(null, () => q(`select portal_push_subscribe($1,'https://fcm.googleapis.com/fcm/send/client1','${'k'.repeat(40)}','${'a'.repeat(16)}','https://kapital.biznimerik.com/#/p/x')`, [tk9])))), 'a client subscribes from the personal page');
// plan reminders
await q(`update workspaces set plan_expires_at = now() + interval '3 days' where id = $1`, [w9.id]);
const nRem = (await q(`select plan_reminders() n`))[0].n;
ok(nRem >= 1 && (await as(U9, () => q(`select count(*)::int n from messages where channel = 'admin' and sender_kind = 'system'`)))[0].n === 1, 'a business gets a reminder 3 days before the plan ends');
await q(`select plan_reminders()`);
ok((await as(U9, () => q(`select count(*)::int n from messages where channel = 'admin' and sender_kind = 'system'`)))[0].n === 1, 'the same reminder is never sent twice');


console.log('\n== 30. Two-step verification and erasing a client for good');
const wsOf = (uid) => as(uid, () => q(`select my_workspace_id() w, is_platform_admin() a`));
ok((await wsOf(U9))[0].w === w9.id, 'without two-step, the password session opens the business');
await q(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [U9]);
ok((await wsOf(U9))[0].w === null, 'two-step on: a password-only session (aal1) sees no business');
ok((await as(U9, () => q(`select count(*)::int n from clients`)))[0].n === 0, 'two-step on: aal1 reads no client');
const aal2 = (fn) => as(U9, async () => { await q(`select set_config('request.jwt.claims', '{"aal":"aal2"}', false)`); try { return await fn(); } finally { await q(`select set_config('request.jwt.claims', '', false)`); } });
ok((await aal2(() => q(`select my_workspace_id() w`)))[0].w === w9.id, 'two-step on: after the code (aal2) the business opens');
await q(`delete from auth.mfa_factors where user_id = $1`, [U9]);
await q(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [ADM]);
ok((await wsOf(ADM))[0].a === false, 'an admin with two-step on needs the code before the panel opens');
await q(`delete from auth.mfa_factors where user_id = $1`, [ADM]);
ok((await wsOf(ADM))[0].a === true, 'the admin panel opens normally otherwise');
ok((await err(() => as(U9, () => q(`select client_erase($1)`, [C9]))))?.includes('erase_open'), 'a client with money still in play cannot be erased');
const C10 = 'c9999999-0000-0000-0000-000000000010';
await as(U9, () => q(`insert into clients (id, workspace_id, name, phone, note) values ($1, $2, 'Lina Toussaint', '+50937000000', 'Vwazen Mari')`, [C10, w9.id]));
const tk10 = (await as(U9, () => q(`select create_participant_link($1, 30) t`, [C10])))[0].t;
await send(U9, 'client', C10, 'Bonjou Lina');
ok((await err(() => as(U2, () => q(`select client_erase($1)`, [C10])))) != null, 'another business cannot erase my client');
ok(!(await err(() => as(U9, () => q(`select client_erase($1)`, [C10])))), 'the owner erases a client with nothing open');
const c10 = (await as(U9, () => q(`select * from clients where id = $1`, [C10])))[0];
ok(c10.name.startsWith('Kliyan efase') && c10.phone === null && c10.note === null && c10.erased_at, 'name, phone and note are wiped');
ok((await q(`select count(*)::int n from audit_log where entity = 'clients' and entity_id = $1 and (coalesce(old_data::text,'') like '%Lina%' or coalesce(new_data::text,'') like '%Lina%' or coalesce(new_data::text,'') like '%37000000%')`, [C10]))[0].n === 0, 'the history no longer holds the old name or phone');
ok((await q(`select count(*)::int n from messages where client_id = $1`, [C10]))[0].n === 0, 'the conversation is deleted');
ok((await err(() => as(null, () => q(`select portal_messages($1)`, [tk10])))) != null, 'the personal page link stops working');
ok((await err(() => as(U9, () => q(`update clients set name = 'Lina Toussaint' where id = $1`, [C10])))) != null, 'an erased client cannot be renamed back');
ok((await err(() => as(U9, () => q(`select client_erase($1)`, [C10])))) != null, 'erasing twice is refused');

console.log('\n== 31. Account deletion request (Google Play rule)');
const delOpen = async (uid) => (await q(`select count(*)::int n from deletion_requests where user_id = $1 and closed_at is null`, [uid]))[0].n;
const delAt = async (ws) => (await q(`select deletion_requested_at d from workspaces where id = $1`, [ws]))[0].d;
const adminMsgs = async (ws) => (await q(`select count(*)::int n from messages where workspace_id = $1 and channel = 'admin' and body like '[EFASE KONT]%'`, [ws]))[0].n;
ok((await err(() => as(null, () => q(`select request_account_deletion('x')`)))) != null, 'a visitor without an account cannot send a deletion request');
const delD1 = (await as(U8, () => q(`select request_account_deletion('Mwen fèmen biznis la') d`)))[0].d;
ok(!!(await delAt(ownerWs.id)), 'the owner request marks the business');
ok(await delOpen(U8) === 1, 'the request is saved for the platform admins');
ok(await adminMsgs(ownerWs.id) === 0, 'the request is not posted in the business thread (members cannot read it)');
const delD2 = (await as(U8, () => q(`select request_account_deletion('ankò') d`)))[0].d;
ok(String(delD1) === String(delD2) && await delOpen(U8) === 1, 'asking twice keeps one request (no flood)');
const mem = (await q(`select user_id from workspace_members where workspace_id = $1 limit 1`, [ownerWs.id]))[0]?.user_id;
ok(!!mem, 'a team member exists for the next checks');
ok((await as(mem, () => q(`select count(*)::int n from deletion_requests where user_id = $1`, [U8])))[0].n === 0, 'a team member cannot read the owner request');
await as(mem, () => q(`select cancel_account_deletion()`));
ok(!!(await delAt(ownerWs.id)) && await delOpen(U8) === 1, 'a team member cannot cancel the owner request');
await as(mem, () => q(`select request_account_deletion(null)`));
ok(await delOpen(mem) === 1, 'a team member can ask to delete their own account');
const NOWS = '7d0c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
await as(NOWS, () => q(`select request_account_deletion('mwen pa janm fini kreye biznis la')`));
ok(await delOpen(NOWS) === 1, 'an account without a business (Onboarding) can ask too');
ok((await err(() => as(U8, () => q(`select admin_deletion_requests(true)`))))?.includes('forbidden'), 'only platform admins list the requests');
ok((await as(ADM, () => q(`select count(*)::int n from admin_deletion_requests(true)`)))[0].n >= 3, 'platform admins see every open request');
await as(U8, () => q(`select cancel_account_deletion()`));
ok(!(await delAt(ownerWs.id)) && await delOpen(U8) === 0, 'the owner can cancel the request');

console.log('\n== 32. BN Enterprise link (secret key, totals, controlled actions)');
const BNE = 'bne_' + 'k'.repeat(60);
await q(`insert into bne.keys (key_hash) values (extensions.digest($1, 'sha256'))`, [BNE]);
const wsB = (await q(`select id, business_name from workspaces order by created_at limit 1`))[0];
ok((await err(() => as(null, () => q(`select bne_stats(null)`))))?.includes('forbidden'), 'without the key, BN Enterprise totals are refused');
ok((await err(() => as(null, () => q(`select bne_stats($1)`, ['bne_' + 'x'.repeat(60)]))))?.includes('forbidden'), 'a wrong key is refused');
ok((await err(() => as(U1, () => q(`select bne_businesses('short')`))))?.includes('forbidden'), 'a signed-in business owner without the key is refused');
ok((await err(() => as(null, () => q(`select count(*) from bne.keys`)))) != null, 'the key table cannot be read over the API');
const bst = (await as(null, () => q(`select bne_stats($1) s`, [BNE])))[0].s;
ok(bst.businesses >= 1 && "revenue_htg" in bst && "active_users" in bst, 'with the key, the totals come back');
ok(!JSON.stringify(bst).includes('Rose Pierre'), 'totals hold no client name');
const lb = (await as(null, () => q(`select bne_businesses($1, '', 5, 0) l`, [BNE])))[0].l;
ok(lb.total >= 1 && lb.items.length >= 1 && lb.items[0].name && !('owner_id' in lb.items[0]) && !('phone' in lb.items[0]), 'the list holds name, plan and status only');
ok((await err(() => as(null, () => q(`select bne_action($1, 'suspend', $2, '{}', null, null)`, [BNE, wsB.id]))))?.includes('invalid_input'), 'an action without the name of who asked is refused');
ok((await err(() => as(null, () => q(`select bne_action($1, 'drop_everything', $2, '{}', 'Prezidan', 'PREZIDAN')`, [BNE, wsB.id]))))?.includes('invalid_input'), 'an unknown action is refused');
const sus = (await as(null, () => q(`select bne_action($1, 'suspend', $2, '{}', 'Remyson', 'R-2026-001') r`, [BNE, wsB.id])))[0].r;
ok(sus.status === 'suspended', 'BN Enterprise can suspend a business');
ok((await q(`select count(*)::int n from audit_log where entity_id = $1 and action = 'BNE:suspend' and new_data->'_bne'->>'ref' = 'R-2026-001'`, [wsB.id]))[0].n === 1, 'the suspension is in the journal with who and which resolution');
await as(null, () => q(`select bne_action($1, 'unsuspend', $2, '{}', 'Remyson', 'PREZIDAN')`, [BNE, wsB.id]));
const pl = (await as(null, () => q(`select bne_action($1, 'set_plan', $2, '{"plan":"basic","months":3}', 'Remyson', 'PREZIDAN') r`, [BNE, wsB.id])))[0].r;
const mo = (Date.parse(pl.plan_expires_at) - Date.now()) / 864e5;
ok(pl.plan === 'basic' && mo > 85 && mo < 95, 'set_plan gives the plan for the months asked');
ok((await err(() => as(null, () => q(`select bne_action($1, 'set_plan', $2, '{"plan":"basic","months":99}', 'Remyson', 'PREZIDAN')`, [BNE, wsB.id]))))?.includes('invalid_input'), 'more than 24 months is refused');
ok((await err(() => as(null, () => q(`select bne_action($1, 'set_plan', $2, '{"plan":"gold","months":1}', 'Remyson', 'PREZIDAN')`, [BNE, wsB.id]))))?.includes('invalid_input'), 'an unknown plan is refused');
await as(null, () => q(`select bne_action($1, 'set_plan', $2, '{"plan":"free"}', 'Remyson', 'PREZIDAN')`, [BNE, wsB.id]));
ok((await err(() => as(null, () => q(`select bne_action($1, 'extend_trial', $2, '{"days":500}', 'Remyson', 'PREZIDAN')`, [BNE, wsB.id]))))?.includes('invalid_input'), 'a trial longer than 90 days is refused');
ok((await err(() => as(null, () => q(`select bne_action($1, 'suspend', $2, '{}', 'Remyson', 'PREZIDAN')`, [BNE, '00000000-0000-0000-0000-0000000000ff']))))?.includes('not_found'), 'an unknown business is reported');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
