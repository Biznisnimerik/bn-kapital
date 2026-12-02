<script lang="ts">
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
  import type { Currency, FeeKind, TxType } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';

  /** Public, read-only statement for one participant (secret link, no account needed). */
  let { token }: { token: string } = $props();
  type PTx = { at: string; type: TxType; amount_cents: number; fee_cents?: number; receipt_no: string; reversed: boolean; done?: number; total?: number; cycle?: number; balance_after_cents?: number };
  type PTk = { name: string; kind: 'fixed' | 'increasing'; currency: Currency; target: number; base_cents: number; frequency: string; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; fee_kind: FeeKind; fee_value: number; withdrawal_policy?: 'any' | 'completed' | 'date'; withdrawal_date?: string | null; done: number; fees_cents: number; balance_cents: number; transactions: PTx[] };
  type PSb = { name: string; currency: Currency; amount_cents: number; frequency: string; frequency_days: number | null; start_date: string; end_date: string | null; rules: string; fee_kind: FeeKind; fee_value: number; round: number | null; total_hands: number; hands: { position: number; received: boolean }[]; transactions: PTx[] };
  type Data = { business: string; client: string; as_of: string; premium?: boolean; tikane: PTk[]; sabotay: PSb[]; error?: string };
  let data = $state<Data | null>(null), phase = $state<'loading' | 'ok' | 'invalid' | 'error'>('loading'), err = $state('');

  async function load() {
    phase = 'loading';
    try {
      const { data: d, error } = await supabase.rpc('participant_portal', { p_token: token });
      if (error) throw error;
      if (!d || (d as Data).error) { phase = 'invalid'; return; }
      data = d as Data; phase = 'ok';
    } catch (x) { err = errText(x); phase = 'error'; }
  }
  $effect(() => { void token; void load(); });
  const m = (c: number, cur: Currency) => formatMoney(c, cur, locale());
  const today = haitiToday();
  const daysTo = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 864e5);
  /** premium: next deposit date of a Ti Kane, and the date each Sabotay hand receives the pot */
  const nextDue = (s: PTk) => (s.done >= s.target ? null : addPeriod(s.start_date, s.done, s.frequency as Frequency, s.frequency_days));
  const handDate = (g: PSb, pos: number) => addPeriod(g.start_date, pos - 1, g.frequency as Frequency, g.frequency_days);
  const ring = (done: number, total: number) => { const c = 2 * Math.PI * 34; return `${(Math.min(1, total ? done / total : 0) * c).toFixed(1)} ${c.toFixed(1)}`; };
  let busy = $state(false), dlMsg = $state('');
  async function statement() {
    if (!data) return;
    busy = true;
    try {
      const d = data;
      const { buildPdf } = await import('../lib/export/pdf');
      const { deliver } = await import('../lib/export/download');
      const blob = await buildPdf({ business: d.business, title: `${t('pt_statement')} · ${d.client}`, subtitle: `${t('pt_as_of')} ${when(d.as_of)}`, footer: 'Biznis Nimerik Kapital · www.biznimerik.com',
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
  const when = (iso: string) => { const p = haitiParts(Date.parse(iso)); return `${formatDate(haitiToday(Date.parse(iso)))} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };
</script>

<div class="public" class:premium={data?.premium}>
  <header class="pub-top"><div class="brand"><img src="/logo.png" alt="" width="34" height="34" />Biznis Nimerik Kapital</div><LangSwitch /></header>
  {#if phase === 'loading'}<div class="empty">{t('loading')}</div>
  {:else if phase === 'invalid'}<div class="card pub-msg"><h2>{t('pt_invalid')}</h2><p class="muted">{t('pt_invalid_help')}</p></div>
  {:else if phase === 'error'}<div class="card pub-msg"><p>{err}</p><button class="btn primary" onclick={load}>{t('retry')}</button></div>
  {:else if data}
    <section class="hero-card">
      <div class="lbl" style="margin:0">{data.business}</div>
      <div class="big" style="font-size:28px">{data.client}</div>
      <div class="lbl" style="margin:8px 0 0">{t('pt_as_of')} {when(data.as_of)} ({t('haiti_time')})</div>
      {#if data.premium}<span class="prem-badge"><Icon name="star" size={13} /> Premium</span>{/if}
    </section>
    {#if data.premium}<button class="btn primary block" style="margin-top:12px" disabled={busy} onclick={statement}><Icon name="download" size={16} /> {busy ? t('loading') : t('pt_download')}</button>
      {#if dlMsg}<div class="banner warn" role="alert" style="margin-top:8px">{dlMsg}</div>{/if}{/if}

    {#each data.tikane as s (s.name + s.start_date)}
      <section class="card pub-sec">
        <div class="pub-head"><b>Ti Kanè · {s.name}</b><span class="badge">{freqLabel(s.frequency, s.frequency_days)}</span></div>
        {#if data.premium}
          {@const nd = nextDue(s)}
          <div class="prem-row">
            <svg class="ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" /><circle class="fg" cx="40" cy="40" r="34" stroke-dasharray={ring(s.done, s.target)} /></svg>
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
          <div class="pub-big">{m(s.balance_cents, s.currency)}</div>
          <div class="muted">{t('tk_progress', { done: s.done, total: s.target })} · {t('fee_short')}: {feeText(s, s.currency, 'tk')}{#if s.fees_cents} ({m(s.fees_cents, s.currency)}){/if}</div>
          <div class="pbar"><i style="width:{Math.round((s.done / s.target) * 100)}%"></i></div>
        {/if}
        {#if s.rules}<details><summary>{t('tk_rules').split(' (')[0]}</summary><p class="muted" style="white-space:pre-wrap">{s.rules}</p></details>{/if}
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
        {#if g.rules}<details><summary>{t('tk_rules').split(' (')[0]}</summary><p class="muted" style="white-space:pre-wrap">{g.rules}</p></details>{/if}
        <h3 class="pub-h3">{t('pt_history')}</h3>
        {#each g.transactions as x (x.receipt_no)}
          <div class="rrow" class:rev={x.reversed}><span>{t(`tx_${x.type}` as Key)} · {t('sb_round')} {x.cycle} · {when(x.at)}<br /><small>{x.receipt_no}</small></span>
            <!-- client's point of view: a contribution leaves their pocket, a payout is money they RECEIVE (net of the fee) -->
            <b class:pos={x.type === 'payout'}>{x.type === 'payout' ? '+' : '−'}{m(x.type === 'payout' ? x.amount_cents - (x.fee_cents ?? 0) : x.amount_cents, g.currency)}{#if x.fee_cents}<small class="muted"> ({t('fee_short')} {m(x.fee_cents, g.currency)})</small>{/if}</b></div>
        {:else}<div class="empty">{t('no_tx')}</div>{/each}
      </section>
    {/each}
    {#if !data.tikane.length && !data.sabotay.length}<div class="empty">{t('pt_empty')}</div>{/if}
    <p class="muted" style="text-align:center;margin:22px 0">{t('pt_private')}</p>
  {/if}
</div>
