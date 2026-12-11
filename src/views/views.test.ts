import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import 'fake-indexeddb/auto';

const { oauth } = vi.hoisted(() => ({ oauth: vi.fn(async () => ({ data: {}, error: null })) }));
vi.mock('../lib/supabase', () => ({ supabase: { auth: { signInWithOAuth: oauth }, from: () => ({}), rpc: async () => ({ data: null, error: null }) } }));

import { BnkDB } from '../lib/data/db';
import { auth } from '../lib/state/auth.svelte';
import { ui } from '../lib/state/ui.svelte';
import Login from './Login.svelte';
import Onboarding from './Onboarding.svelte';
import People from './People.svelte';
import TiKaneDetail from './TiKaneDetail.svelte';
import SabotayDetail from './SabotayDetail.svelte';
import Calendar from './Calendar.svelte';
import Receipt from '../lib/ui/Receipt.svelte';
import type { Client, TikaneMember, TikaneSession } from '../lib/domain/types';

let n = 0;
function signedIn(offline = true) {
  const db = new BnkDB(`v${++n}`);
  auth.db = db;
  auth.session = { user: { id: 'u' } } as never;
  auth.workspace = { id: 'w', owner_id: 'u', business_name: 'Kay Maryz', plan: 'basic', trial_ends_at: new Date().toISOString(), plan_expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), receipt_seq: 0, created_at: '' };
  auth.plan = { code: 'basic', name: 'Basic', price_htg: 250, max_tikane_month: 3, max_sabotay_month: 3, offline_enabled: offline, participant_links: true };
  return db;
}
beforeEach(() => { ui.setLang('en'); });
afterEach(() => cleanup());

describe('Login', () => {
  it('validates the e-mail and password before calling the server', async () => {
    render(Login);
    await fireEvent.click(screen.getByRole('tab', { name: 'Sign in' }));
    await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email.')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    await fireEvent.input(screen.getByLabelText('Password'), { target: { value: '123' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Password must be at least 8 characters.')).toBeTruthy();
  });
  it('offers Google sign-in (OAuth with PKCE redirect to this origin)', async () => {
    render(Login);
    await fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }));
    expect(oauth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: location.origin } });
  });
  it('opens on account creation for a new phone: business name, phone, location, then e-mail; Google below', async () => {
    localStorage.removeItem('bnk-known');
    render(Login);
    expect(screen.getByRole('tab', { name: 'Create account' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText('Your business name')).toBeTruthy();
    expect(screen.getByLabelText('Business phone')).toBeTruthy();
    expect(screen.getByLabelText('Business street address (optional)')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Your business name'), { target: { value: 'Kay Maryz' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByText('Enter a valid phone number.')).toBeTruthy();
  });
});

describe('People', () => {
  it('adds a person and refuses a duplicate name', async () => {
    signedIn(); render(People);
    for (const [name, expectErr] of [['Rose Pierre', false], ['rose pierre', true]] as const) {
      await fireEvent.click(screen.getByRole('button', { name: '+ New person' }));
      await fireEvent.input(await screen.findByLabelText('Person’s name'), { target: { value: name } });
      await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      if (expectErr) expect(await screen.findByText('This person is already in the list.')).toBeTruthy();
      else await waitFor(() => expect(screen.getByText('Rose Pierre')).toBeTruthy());
    }
  });
});

describe('Ti Kane deposit flow', () => {
  it('confirms, records 100 then 200 (increasing), and shows a bank-style provisional receipt', async () => {
    const db = signedIn();
    const client: Client = { id: 'c1', workspace_id: 'w', name: 'Rose Pierre', phone: null, note: null, status: 'active', created_at: '' };
    const session: TikaneSession = { id: 's1', workspace_id: 'w', name: 'Kanè 100', kind: 'increasing', base_cents: 10000, currency: 'HTG', deposits_target: 5, frequency: 'daily', frequency_days: null, start_date: '2026-11-01', end_date: null, withdrawal_policy: 'any', withdrawal_date: null, rules: 'Pa gen retrè bonè', created_at: '' };
    const member: TikaneMember = { id: 'm1', workspace_id: 'w', session_id: 's1', client_id: 'c1', created_at: '' };
    await db.clients.put(client); await db.sessions.put(session); await db.members.put(member);
    render(TiKaneDetail, { id: 's1' }); render(Receipt);
    const dep1 = await screen.findByRole('button', { name: /^Deposit HTG\s100\.00/ });
    await fireEvent.click(dep1);
    await fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('PROV-0001')).toBeTruthy();
    expect(screen.getByText('Kay Maryz', { selector: 'b' })).toBeTruthy();
    expect(screen.getByText('1 / 5')).toBeTruthy();
    expect(screen.getByText('Waiting to sync', { exact: false })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const dep2 = await screen.findByRole('button', { name: /^Deposit HTG\s200\.00/ });
    expect(dep2).toBeTruthy();
    expect(await db.transactions.count()).toBe(1);
    expect(await db.outbox.where('failed').equals(0).count()).toBe(1);
  });
});

describe('Sabotay flow', () => {
  it('collects every hand, pays the pot to the first hand, then moves on to round 2', async () => {
    const db = signedIn();
    const mk = (id: string, name: string): Client => ({ id, workspace_id: 'w', name, phone: null, note: null, status: 'active', created_at: '' });
    await db.clients.bulkPut([mk('c1', 'Rose Pierre'), mk('c2', 'Jean Baptiste')]);
    await db.groups.put({ id: 'g1', workspace_id: 'w', name: 'Sòl Fanmi', amount_cents: 50000, currency: 'HTG', frequency: 'weekly', frequency_days: null, start_date: '2026-11-01', end_date: null, rules: '', created_at: '' });
    await db.hands.bulkPut([1, 2, 3].map((p) => ({ id: `h${p}`, workspace_id: 'w', group_id: 'g1', client_id: p === 2 ? 'c2' : 'c1', position: p, created_at: '' })));
    render(SabotayDetail, { id: 'g1' }); render(Receipt);
    expect(await screen.findByText(/Round 1\/3/)).toBeTruthy();
    for (let k = 0; k < 3; k++) {
      const btn = (await screen.findAllByRole('button', { name: /^Collect HTG\s500\.00/ }))[0];
      await fireEvent.click(btn);
      await fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
      await fireEvent.click(await screen.findByRole('button', { name: 'Close' }, { timeout: 5000 }));
    }
    await fireEvent.click(await screen.findByRole('button', { name: 'Pay out the pot' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('HTG 1,500.00', { selector: 'b' }, { timeout: 5000 })).toBeTruthy();
    await fireEvent.click(await screen.findByRole('button', { name: 'Close' }, { timeout: 5000 }));
    expect(await screen.findByText(/Round 2\/3/)).toBeTruthy();
    expect((await db.transactions.toArray()).map((t) => t.type).sort()).toEqual(['contribution', 'contribution', 'contribution', 'payout']);
  });
});

describe('Calendar (Haiti time)', () => {
  afterEach(() => vi.useRealTimers());
  it('shows Haiti time (UTC-5), marks transaction days and lists due dates for the chosen day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-01T15:00:00Z'));
    const db = signedIn();
    await db.clients.put({ id: 'c1', workspace_id: 'w', name: 'Rose Pierre', phone: null, note: null, status: 'active', created_at: '' });
    await db.sessions.put({ id: 's1', workspace_id: 'w', name: 'Kanè 100', kind: 'fixed', base_cents: 10000, currency: 'HTG', deposits_target: 3, frequency: 'daily', frequency_days: null, start_date: '2026-12-05', end_date: null, withdrawal_policy: 'any', withdrawal_date: null, rules: '', created_at: '' });
    await db.members.put({ id: 'm1', workspace_id: 'w', session_id: 's1', client_id: 'c1', created_at: '' });
    await db.transactions.put({ id: 't1', workspace_id: 'w', client_id: 'c1', type: 'deposit', currency: 'HTG', amount_cents: 10000, effect_cents: 10000, session_id: 's1', group_id: null, hand_id: null, cycle: null, reverses_id: null, note: null, occurred_at: '2026-12-01T16:00:00Z', created_at: '', client_ref: null, receipt_no: 'BNK-1', verify_code: null, balance_after_cents: 10000, progress_done: 1, progress_total: 3, sync: 'synced' });
    const { container } = render(Calendar);
    expect(await screen.findByText('10:00')).toBeTruthy();                       // 15:00 UTC = 10:00 in Haiti
    expect(screen.getByText('Tuesday 1 December 2026')).toBeTruthy();
    expect(screen.getByText('December 2026')).toBeTruthy();
    await waitFor(() => expect(container.querySelectorAll('.day[data-date="2026-12-01"] .dots i').length).toBe(1));
    expect(await screen.findByText('Rose Pierre')).toBeTruthy();                // today's transaction is listed
    await fireEvent.click(container.querySelector('.day[data-date="2026-12-06"]') as Element);
    expect(await screen.findByText(/Deposit #2/)).toBeTruthy();                 // next due date = start + deposits already made
    await fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('January 2027')).toBeTruthy();
  });
});

describe('Onboarding guide', () => {
  it('walks a new owner through name, phone, place and a summary before creating the business', async () => {
    const was = { session: auth.session, workspaceError: auth.workspaceError, inviteError: auth.inviteError }; // shared state: put it back for the tests after
    auth.session = { user: { id: 'u2', user_metadata: {} } } as never;
    auth.workspaceError = null as never; auth.inviteError = null as never;
    const create = vi.spyOn(auth, 'createWorkspace').mockResolvedValue(undefined as never);
    try {
    render(Onboarding);
    await fireEvent.click(screen.getByRole('button', { name: /Create my business/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Enter a name of 2 to 60 characters.')).toBeTruthy();
    await fireEvent.input(screen.getByLabelText('Your business name'), { target: { value: 'Boutik Mari' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await fireEvent.input(await screen.findByLabelText(/phone/i), { target: { value: '123' } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));                // skipping clears the bad phone
    await fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect(await screen.findByText('Check the details')).toBeTruthy();
    expect(screen.getByText('Boutik Mari')).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Create my business' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('Boutik Mari', '', ''));
    } finally { create.mockRestore(); Object.assign(auth, was); }
  });
});
