<script lang="ts">
  import RulesView from '../lib/ui/RulesView.svelte';
  import Icon from '../lib/ui/Icon.svelte';
  import { supabase } from '../lib/supabase';
  import { t, locale, errText } from '../lib/state/ui.svelte';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday, haitiParts, addPeriod } from '../lib/domain/dates';
  import type { Frequency } from '../lib/domain/types';
  import { feeText } from '../lib/ui/fee';
  import { payoutFee } from '../lib/domain/fees';
  import { freqLabel } from '../lib/ui/format';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import Jar3D from '../lib/ui/Jar3D.svelte';
  import InstallApp from '../lib/ui/InstallApp.svelte';
  import { rememberPortal } from '../lib/portalLink.svelte';
  import ThanksSurvey from '../lib/ui/ThanksSurvey.svelte';
  import { logoUrl } from '../lib/logo';
  import type { Currency, FeeKind, TxType } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';
  import Chat, { type ChatItem } from '../lib/ui/Chat.svelte';
  import { enablePortalPush, pushActive, pushPermission } from '../lib/push';

  /** Public, read-only statement for one participant (secret link, no account needed). */
  let { token, onlogin }: { token: string; onlogin?: () => void } = $props();
  type PTx = { at: string; type: TxType; amount_cents: number; fee_cents?: number; receipt_no: string; reversed: boolean; done?: number; total?: number; cycle?: number; balance_after_cents?: number };
  type PTk = { name: string; kind: 'fixed' | 'increasing'; currency: Currency; target: number; base_cents: number; frequency: string; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; fee_kind: FeeKind; fee_value: number; withdrawal_policy?: 'any' | 'completed' | 'date'; withdrawal_date?: string | null; done: number; fees_cents: number; balance_cents: number; transactions: PTx[] };
  type PSb = { name: string; currency: Currency; amount_cents: number; frequency: string; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; fee_kind: FeeKind; fee_value: number; round: number | null; total_hands: number; hands: { position: number; received: boolean }[]; transactions: PTx[] };
  type PLoan = { currency: Currency; principal_cents: number; status: 'active' | 'paid' | 'written_off'; frequency: string; installments: number; first_due: string; purpose: string; remaining_cents: number; paid_cents: number; schedule: { n: number; due: string; amount_cents: number }[]; transactions: PTx[] };
  type PSav = { account_no: string; currency: Currency; kind: 'epay' | 'goal' | null; status: 'active' | 'closed'; rate_bp: number; goal_name: string | null; target_cents: number | null; target_date: string | null; locked: boolean | null; balance_cents: number; transactions: PTx[] };
  type PFund = { name: string; currency: Currency; contribution_cents: number; frequency: string; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; role: string; member_status: 'active' | 'left'; joined_on: string; paid_cents: number; transactions: PTx[] };
  type Data = { business: string; logo?: string | null; client: string; as_of: string; premium?: boolean; tikane: PTk[]; sabotay: PSb[]; loans?: PLoan[]; savings?: PSav[]; funds?: PFund[]; error?: string };
  /** next installment still owed: installments are paid in order, so walk the schedule with what was paid */
  function nextInstallment(l: PLoan) {
    let left = l.paid_cents;
    for (const s of l.schedule) { if (left >= s.amount_cents) { left -= s.amount_cents; continue; } return { ...s, due_now: s.amount_cents - left }; }
    return null;
  }
  const pctOf = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  let data = $state<Data | null>(null), phase = $state<'loading' | 'ok' | 'invalid' | 'error'>('loading'), err = $state('');

  async function load() {
    phase = 'loading';
    try {
      const { data: d, error } = await supabase.rpc('participant_portal', { p_token: token });
      if (error) throw error;
      if (!d || (d as Data).error) { phase = 'invalid'; return; }
      data = d as Data; phase = 'ok'; rememberPortal(token);
    } catch (x) { err = errText(x); phase = 'error'; }
  }
  $effect(() => { void token; void load(); });

  // messages with the business (the client has no account: the personal link is the key)
  let chat = $state<ChatItem[]>([]), push = $state<'on' | 'off' | 'denied' | 'unsupported'>('off'), pushMsg = $state('');
  async function loadChat() {
    const { data: d, error } = await supabase.rpc('portal_messages', { p_token: token });
    if (!error) chat = ((d ?? []) as Array<{ id: string; mine: boolean; name: string; body: string; at: string }>).map((x) => ({ ...x }));
  }
  $effect(() => {
    if (phase !== 'ok') return;
    void loadChat();
    const p = pushPermission();
    void (async () => { push = p === 'unsupported' ? 'unsupported' : p === 'denied' ? 'denied' : (await pushActive()) ? 'on' : 'off'; })();
    const id = setInterval(() => { if (document.visibilityState === 'visible') void loadChat(); }, 30_000);
    return () => clearInterval(id);
  });
  async function sendChat(body: string) {
    const { error } = await supabase.rpc('portal_send', { p_token: token, p_body: body });
    if (error) throw new Error(errText(error));
    await loadChat();
  }
  async function turnOnPush() {
    try { await enablePortalPush(token); push = 'on'; pushMsg = t('msg_push_on'); }
    catch (x) { const m = String((x as Error).message); pushMsg = m.startsWith('push_') ? t(`msg_${m}` as Key) : errText(x); if (m === 'push_denied') push = 'denied'; }
  }
  const m = (c: number, cur: Currency) => formatMoney(c, cur, locale());
  const today = haitiToday();
  const daysTo = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 864e5);
  /** premium: next deposit date of a Ti Kane, and the date each Sabotay hand receives the pot */
  const nextDue = (s: PTk) => (s.done >= s.target ? null : addPeriod(s.start_date, s.done, s.frequency as Frequency, s.frequency_days));
  const handDate = (g: PSb, pos: number) => addPeriod(g.start_date, pos - 1, g.frequency as Frequency, g.frequency_days);
  let busy = $state(false), dlMsg = $state('');
  async function statement() {
    if (!data) return;
    busy = true;
    try {
      const d = data;
      const { buildPdf } = await import('../lib/export/pdf');
      const { deliver } = await import('../lib/export/download');
      const blob = await buildPdf({ logoPath: d.logo, business: d.business, title: `${t('pt_statement')} · ${d.client}`, subtitle: `${t('pt_as_of')} ${when(d.as_of)}`, footer: 'Biznis Nimerik Kapital · www.biznimerik.com',
        kpis: [...d.tikane.map((s) => [`Ti Kanè · ${s.name}`, m(s.balance_cents, s.currency)] as [string, string]), ...d.sabotay.map((g) => [`Sabotay · ${g.name}`, g.round ? `${t('sb_round')} ${g.round}/${g.total_hands}` : t('sb_done')] as [string, string])],
        sections: [...d.tikane.map((s) => ({ heading: `Ti Kanè · ${s.name}`, columns: [t('r_date'), t('r_no'), t('rp_type'), t('tk_amount'), t('r_fee')], right: [3, 4],
          rows: s.transactions.map((x) => [when(x.at), x.receipt_no, t(`tx_${x.type}` as Key) + (x.reversed ? ` (${t('rp_reversed')})` : ''), m(x.amount_cents, s.currency), x.fee_cents ? m(x.fee_cents, s.currency) : '']) })),
          ...d.sabotay.map((g) => ({ heading: `Sabotay · ${g.name}`, columns: [t('r_date'), t('r_no'), t('rp_type'), t('sb_round'), t('tk_amount')], right: [4],
          rows: g.transactions.map((x) => [when(x.at), x.receipt_no, t(`tx_${x.type}` as Key) + (x.reversed ? ` (${t('rp_reversed')})` : ''), String(x.cycle ?? ''), (x.type === 'payout' ? '+' : '-') + m(x.type === 'payout' ? x.amount_cents - (x.fee_cents ?? 0) : x.amount_cents, g.currency)]) }))] });
      await deliver(blob, `releve-${d.client.replace(/[^\p{L}\p{N}]+/gu, '-')}.pdf`, 'application/pdf');
      dlMsg = '';
    } catch (x) {
      dlMsg = (x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic');
    } finally { busy = false; }
  }
  // the client finished a cycle (Ti Kanè target reached, or every Sabotay hand received): thank them once, with an optional survey
  const seenKey = (k: string) => `bnk-thx-${token.slice(0, 12)}-${k}`;
  let dismissed = $state(0);
  const finished = $derived.by(() => {
    void dismissed;
    if (!data) return null;
    const seen = (k: string) => { try { return !!localStorage.getItem(seenKey(k)); } catch { return true; } };
    const tk = data.tikane.find((s) => s.target > 0 && s.done >= s.target && !seen(`tk-${s.name}-${s.start_date}`));
    if (tk) return { key: `tk-${tk.name}-${tk.start_date}`, trigger: 'client_tikane', name: tk.name };
    const sb = data.sabotay.find((g) => g.hands.length > 0 && g.hands.every((h) => h.received) && !seen(`sb-${g.name}-${g.start_date}`));
    if (sb) return { key: `sb-${sb.name}-${sb.start_date}`, trigger: 'client_sabotay', name: sb.name };
    return null;
  });
  function closeThanks() { if (finished) { try { localStorage.setItem(seenKey(finished.key), '1'); } catch { /* storage unavailable */ } } dismissed++; }
  const when = (iso: string) => { const p = haitiParts(Date.parse(iso)); return `${formatDate(haitiToday(Date.parse(iso)))} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };
</script>

<div class="public" class:premium={data?.premium}>
  <header class="pub-top"><div class="brand"><img src="/logo.png" alt="" width="34" height="34" />Biznis Nimerik Kapital</div><LangSwitch /></header>
  {#if onlogin}<button type="button" class="link" style="display:block;margin:0 0 8px auto" onclick={onlogin}>{t('pt_biz_login')}</button>{/if}
  {#if phase === 'loading'}<div class="empty">{t('loading')}</div>
  {:else if phase === 'invalid'}<div class="card pub-msg"><h2>{t('pt_invalid')}</h2><p class="muted">{t('pt_invalid_help')}</p></div>
  {:else if phase === 'error'}<div class="card pub-msg"><p>{err}</p><button class="btn primary" onclick={load}>{t('retry')}</button></div>
  {:else if data}
    <section class="hero-card">
      {#if data.logo}<img class="pt-logo" src={logoUrl(data.logo)} alt={data.business} width="52" height="52" />{/if}
      <div class="lbl" style="margin:0">{data.business}</div>
      <div class="big" style="font-size:28px">{data.client}</div>
      <div class="lbl" style="margin:8px 0 0">{t('pt_as_of')} {when(data.as_of)} ({t('haiti_time')})</div>
      {#if data.premium}<span class="prem-badge"><Icon name="star" size={13} /> Premium</span>{/if}
    </section>
    {#if data.premium}<button class="btn primary block" style="margin-top:12px" disabled={busy} onclick={statement}><Icon name="download" size={16} /> {busy ? t('loading') : t('pt_download')}</button>
      {#if dlMsg}<div class="banner warn" role="alert" style="margin-top:8px">{dlMsg}</div>{/if}{/if}

    {#if finished}
      <section class="card pub-sec thx">
        <ThanksSurvey mode="client" {token} trigger={finished.trigger} refKey={finished.key}
          title={t('cel_client_t', { name: data.client.split(' ')[0] })} message={t(finished.trigger === 'client_tikane' ? 'cel_client_tk_m' : 'cel_client_sb_m', { cycle: finished.name, business: data.business })}
          ondone={closeThanks} />
      </section>
    {/if}

    {#each data.tikane as s (s.name + s.start_date)}
      <section class="card pub-sec">
        <div class="pub-head"><b>Ti Kanè · {s.name}</b><span class="badge">{freqLabel(s.frequency, s.frequency_days)}</span></div>
        {#if data.premium}
          {@const nd = nextDue(s)}
          <div class="prem-row">
            <Jar3D pct={pctOf(s.done, s.target)} tone={s.done >= s.target ? 'ok' : 'gold'} />
            <div><div class="pub-big">{m(s.balance_cents, s.currency)}</div>
              {#if nd}<div class="muted">{t('tk_next_due')}: <b>{formatDate(nd)}</b> · {daysTo(nd) < 0 ? t('tk_late') : daysTo(nd) === 0 ? t('cal_today') : t('pt_in_days', { n: daysTo(nd) })}</div>
              {:else}<div class="muted" style="color:var(--ok)"><Icon name="check" size={14} /> {t('tk_done')}</div>{/if}</div>
          </div>
          {@const dep = s.transactions.filter((x) => x.type === 'deposit' && !x.reversed).reduce((a, x) => a + x.amount_cents, 0)}
          <div class="prem-stats">
            <div><span>{t('pt_deposited')}</span><b>{m(dep, s.currency)}</b></div>
            <div><span>{t('fee_short')}</span><b>{m(s.fees_cents, s.currency)}</b></div>
            <div><span>{t('pt_available')}</span><b class="pos">{m(s.balance_cents, s.currency)}</b></div>
          </div>
          <div class="muted">{t('tk_progress', { done: s.done, total: s.target })} · {t('fee_short')}: {feeText(s, s.currency, 'tk')}</div>
          <div class="muted">{s.withdrawal_policy === 'completed' ? t('pt_wd_after', { n: s.target }) : s.withdrawal_policy === 'date' && s.withdrawal_date ? t('pt_wd_from', { d: formatDate(s.withdrawal_date) }) : t('pt_wd_any')}</div>
        {:else}
          <Jar3D pct={pctOf(s.done, s.target)} tone={s.done >= s.target ? 'ok' : 'gold'} label={m(s.balance_cents, s.currency)} sub={t('tk_progress', { done: s.done, total: s.target })} />
          <div class="muted" style="margin-top:8px">{t('tk_progress', { done: s.done, total: s.target })} · {t('fee_short')}: {feeText(s, s.currency, 'tk')}{#if s.fees_cents} ({m(s.fees_cents, s.currency)}){/if}</div>
        {/if}
        {#if s.rules}<details><summary>{t('tk_rules').split(' (')[0]}</summary><RulesView text={s.rules} /></details>{/if}
        <h3 class="pub-h3">{t('pt_history')}</h3>
        {#each s.transactions as x (x.receipt_no)}
          <div class="rrow" class:rev={x.reversed}><span>{t(`tx_${x.type}` as Key)}{#if x.done} #{x.done}{/if} · {when(x.at)}<br /><small>{x.receipt_no}</small></span>
            <b>{x.type === 'withdrawal' ? '−' : '+'}{m(x.amount_cents, s.currency)}{#if x.fee_cents}<small class="muted"> ({t('fee_short')} {m(x.fee_cents, s.currency)})</small>{/if}</b></div>
        {:else}<div class="empty">{t('no_tx')}</div>{/each}
      </section>
    {/each}

    {#each data.sabotay as g (g.name + g.start_date)}
      <section class="card pub-sec">
        <div class="pub-head"><b>Sabotay · {g.name}</b><span class="badge">{freqLabel(g.frequency, g.frequency_days)}</span></div>
        <div class="pub-big">{m(g.amount_cents * g.total_hands, g.currency)}</div>
        <div class="muted">{m(g.amount_cents, g.currency)} / {t('sb_hand').toLowerCase()} · {g.total_hands} {t('sb_hands').toLowerCase()} · {t('fee_short')}: {feeText(g, g.currency, 'sb')}</div>
        <div class="muted" style="margin-top:6px">{g.round ? `${t('sb_round')} ${g.round}/${g.total_hands}` : t('sb_done')}</div>
        {#if data.premium}
          {@const next = g.hands.find((h) => !h.received)}
          {#if next}
            {@const potC = g.amount_cents * g.total_hands}
            <div class="prem-next">
              <span>{t('pt_next_payout', { n: next.position })}</span>
              <b>{formatDate(handDate(g, next.position))}{#if daysTo(handDate(g, next.position)) >= 0} · {daysTo(handDate(g, next.position)) === 0 ? t('cal_today') : t('pt_in_days', { n: daysTo(handDate(g, next.position)) })}{/if}</b>
              <span>{t('pt_you_receive')} <b class="pos">{m(potC - payoutFee(g, potC, g.amount_cents), g.currency)}</b></span>
            </div>
          {/if}
        {/if}
        <h3 class="pub-h3">{t('pt_your_hands')}</h3>
        <div class="chips-row">{#each g.hands as h (h.position)}<span class="pill-pos" class:done={h.received}>#{h.position} · {h.received ? t('sb_received') : g.round === h.position ? t('sb_receives') : t('pt_waiting')}{#if data.premium && !h.received} · {formatDate(handDate(g, h.position))}{/if}</span>{/each}</div>
        {#if g.rules}<details><summary>{t('tk_rules').split(' (')[0]}</summary><RulesView text={g.rules} /></details>{/if}
        <h3 class="pub-h3">{t('pt_history')}</h3>
        {#each g.transactions as x (x.receipt_no)}
          <div class="rrow" class:rev={x.reversed}><span>{t(`tx_${x.type}` as Key)} · {t('sb_round')} {x.cycle} · {when(x.at)}<br /><small>{x.receipt_no}</small></span>
            <!-- client's point of view: a contribution leaves their pocket, a payout is money they RECEIVE (net of the fee) -->
            <b class:pos={x.type === 'payout'}>{x.type === 'payout' ? '+' : '−'}{m(x.type === 'payout' ? x.amount_cents - (x.fee_cents ?? 0) : x.amount_cents, g.currency)}{#if x.fee_cents}<small class="muted"> ({t('fee_short')} {m(x.fee_cents, g.currency)})</small>{/if}</b></div>
        {:else}<div class="empty">{t('no_tx')}</div>{/each}
      </section>
    {/each}
    {#each data.loans ?? [] as l, li (li)}
      {@const nx = l.status === 'active' ? nextInstallment(l) : null}
      {@const total = l.paid_cents + Math.max(0, l.remaining_cents)}
      <section class="card pub-sec">
        <div class="pub-head"><b>{t('pt_loan')} · {m(l.principal_cents, l.currency)}</b><span class="badge">{t(`kr_st_${l.status}` as Key)}</span></div>
        <div class="pub-big">{m(Math.max(0, l.remaining_cents), l.currency)}</div>
        <div class="muted">{t('kr_remaining')} · {t('pt_paid_so_far')}: {m(l.paid_cents, l.currency)}</div>
        <div style="margin-top:10px"><Jar3D pct={pctOf(l.paid_cents, total)} tone="blue" label={m(l.paid_cents, l.currency)} sub={t('pt_paid_so_far')} /></div>
        {#if nx}
          <div class="prem-next">
            <span>{t('kr_next')} #{nx.n}</span>
            <b>{formatDate(nx.due)} · {daysTo(nx.due) < 0 ? t('tk_late') : daysTo(nx.due) === 0 ? t('cal_today') : t('pt_in_days', { n: daysTo(nx.due) })}</b>
            <span>{t('pt_amount_due')} <b>{m(nx.due_now, l.currency)}</b></span>
          </div>
        {/if}
        {#if l.purpose}<div class="muted" style="margin-top:8px">{l.purpose}</div>{/if}
        <details><summary>{t('pt_schedule')} ({l.installments})</summary>
          {#each l.schedule as s (s.n)}<div class="rrow"><span>#{s.n} · {formatDate(s.due)}</span><b>{m(s.amount_cents, l.currency)}</b></div>{/each}
        </details>
        <h3 class="pub-h3">{t('pt_history')}</h3>
        {#each l.transactions as x (x.receipt_no)}
          <div class="rrow" class:rev={x.reversed}><span>{t(`tx_${x.type}` as Key)} · {when(x.at)}<br /><small>{x.receipt_no}</small></span>
            <b class:pos={x.type === 'loan_out'}>{x.type === 'loan_out' ? '+' : '−'}{m(x.amount_cents, l.currency)}</b></div>
        {:else}<div class="empty">{t('no_tx')}</div>{/each}
      </section>
    {/each}

    {#each data.savings ?? [] as a (a.account_no)}
      {@const goal = a.kind === 'goal'}
      <section class="card pub-sec">
        <div class="pub-head"><b>{goal ? `${t('nav_ekonomi')} · ${a.goal_name ?? ''}` : `${t('nav_epay')} · ${a.account_no}`}</b>{#if a.status === 'closed'}<span class="badge off">{t('closed')}</span>{:else if goal && a.locked}<span class="badge">{t('pt_locked')}</span>{/if}</div>
        <div class="pub-big">{m(a.balance_cents, a.currency)}</div>
        {#if goal && a.target_cents}
          <div class="muted">{t('ek_target')}: {m(a.target_cents, a.currency)}{#if a.target_date} · {formatDate(a.target_date)}{/if} · {pctOf(a.balance_cents, a.target_cents)}%</div>
          <div style="margin-top:10px"><Jar3D pct={pctOf(a.balance_cents, a.target_cents)} tone={a.balance_cents >= a.target_cents ? 'ok' : 'gold'} label={m(a.target_cents, a.currency)} sub={t('ek_target')} /></div>
        {:else}
          <div class="muted">{t('ep_balance')}{#if a.rate_bp} · {t('pt_rate_year', { n: (a.rate_bp / 100).toLocaleString(locale()) })}{/if}</div>
        {/if}
        <h3 class="pub-h3">{t('pt_history')}</h3>
        {#each a.transactions as x (x.receipt_no)}
          <div class="rrow" class:rev={x.reversed}><span>{t(`tx_${x.type}` as Key)} · {when(x.at)}<br /><small>{x.receipt_no}</small></span>
            <b class:pos={x.type !== 'sav_out'}>{x.type === 'sav_out' ? '−' : '+'}{m(x.amount_cents, a.currency)}</b></div>
        {:else}<div class="empty">{t('no_tx')}</div>{/each}
      </section>
    {/each}

    {#each data.funds ?? [] as f (f.name + f.start_date)}
      <section class="card pub-sec">
        <div class="pub-head"><b>{t('nav_solidarite')} · {f.name}</b><span class="badge">{t(`role_${f.role}` as Key)}</span></div>
        <div class="pub-big">{m(f.paid_cents, f.currency)}</div>
        <div class="muted">{t('pt_contributed')} · {m(f.contribution_cents, f.currency)} / {freqLabel(f.frequency, f.frequency_days)}</div>
        {#if f.rules}<details><summary>{t('tk_rules').split(' (')[0]}</summary><RulesView text={f.rules} /></details>{/if}
        <h3 class="pub-h3">{t('pt_history')}</h3>
        {#each f.transactions as x (x.receipt_no)}
          <div class="rrow" class:rev={x.reversed}><span>{t(`tx_${x.type}` as Key)} · {when(x.at)}<br /><small>{x.receipt_no}</small></span>
            <b class:pos={x.type === 'sol_aid'}>{x.type === 'sol_aid' ? '+' : '−'}{m(x.amount_cents, f.currency)}</b></div>
        {:else}<div class="empty">{t('no_tx')}</div>{/each}
      </section>
    {/each}

    <section class="card pub-sec">
      <div class="pub-head"><b>{t('pt_msg_title', { biz: data.business })}</b>
        {#if push === 'off'}<button class="btn sm" onclick={turnOnPush}>{t('msg_push_btn')}</button>{/if}</div>
      <p class="muted" style="margin:0 0 8px">{t('pt_msg_help')}{#if push === 'off'} {t('msg_push_help')}{/if}</p>
      {#if pushMsg}<div class="banner" role="status" style="margin-bottom:8px">{pushMsg}</div>{/if}
      <Chat items={chat.map((x) => ({ ...x, mine: x.mine }))} onsend={sendChat} loc={locale()} max={1000}
        placeholder={t('msg_write')} sendLabel={t('msg_send')} emptyLabel={t('msg_empty')} />
    </section>

    {#if !data.tikane.length && !data.sabotay.length && !data.loans?.length && !data.savings?.length && !data.funds?.length}<div class="empty">{t('pt_empty')}</div>{/if}
    <InstallApp />
    <p class="muted" style="text-align:center;margin:22px 0">{t('pt_private')}</p>
  {/if}
</div>
