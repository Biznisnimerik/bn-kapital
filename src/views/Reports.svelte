<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, locale } from '../lib/state/ui.svelte';
  import { buildReport, monthBounds, type Period, type Report } from '../lib/domain/report';
  import { formatMoney } from '../lib/domain/money';
  import { formatDate, haitiToday, isValidDate } from '../lib/domain/dates';
  import { buildXlsx, type Sheet } from '../lib/export/xlsx';
  import { deliver } from '../lib/export/download';
  import type { Client, Currency, SabotayGroup, SabotayHand, TikaneMember, TikaneSession, Transaction } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';
  import { router } from '../lib/router.svelte';
  import Stats from '../lib/ui/Stats.svelte';
  // statistics are part of Basic and Plus
  const statsAllowed = $derived(auth.plan?.code === 'basic' || auth.plan?.code === 'plus' || auth.workspace?.plan === 'basic' || auth.workspace?.plan === 'plus');

  const txs = live(() => auth.db!.transactions.toArray(), [] as Transaction[]);
  const clients = live(() => auth.db!.clients.orderBy('name').toArray(), [] as Client[]);
  const sessions = live(() => auth.db!.sessions.toArray(), [] as TikaneSession[]);
  const members = live(() => auth.db!.members.toArray(), [] as TikaneMember[]);
  const groups = live(() => auth.db!.groups.toArray(), [] as SabotayGroup[]);
  const hands = live(() => auth.db!.hands.toArray(), [] as SabotayHand[]);

  const today = haitiToday();
  let mode = $state<'month' | 'last' | 'all' | 'custom'>('month'), from = $state(monthBounds(today).from as string), to = $state(today), person = $state(router.segs[0] === 'reports' ? router.segs[1] ?? '' : ''), busy = $state(false);
  const period = $derived<Period>(mode === 'month' ? monthBounds(today) : mode === 'last' ? monthBounds(today, 1) : mode === 'all' ? { from: null, to: null }
    : { from: isValidDate(from) ? from : null, to: isValidDate(to) ? to : null });
  const funds = live(() => auth.db!.funds.toArray(), [] as { id: string; name: string }[]);
  const savs = live(() => auth.db!.savAccounts.toArray(), [] as { id: string; account_no: string }[]);
  const r: Report = $derived(buildReport({ period, clientId: person || null, clients: clients.value, sessions: sessions.value, members: members.value, groups: groups.value, hands: hands.value, txs: txs.value, funds: funds.value, savs: savs.value }));
  const curs = $derived((['HTG', 'USD'] as Currency[]).filter((c) => r.totals[c].count > 0 || c === 'HTG'));
  const m = (c: number, cur: Currency) => formatMoney(c, cur, locale());
  const periodText = $derived(period.from || period.to ? `${period.from ? formatDate(period.from) : '…'} → ${period.to ? formatDate(period.to) : '…'}` : t('rp_all'));
  const who = $derived(person ? clients.value.find((c) => c.id === person)?.name ?? '' : t('rp_everyone'));
  const business = $derived(auth.workspace?.business_name ?? '');
  const fileBase = $derived(`BNK-${(person ? who : 'rapo').replace(/[^\p{L}\p{N}]+/gu, '-')}-${period.from ?? 'debut'}_${period.to ?? today}`);
  const typeName = (x: Transaction['type']) => t(`tx_${x}` as Key);

  async function excel() {
    busy = true;
    try {
      const sheets: Sheet[] = [
        { name: t('rp_summary'), columns: [t('tk_currency'), t('deposits'), t('withdrawals'), t('rp_ctb'), t('rp_payouts'), t('fee_earned'), t('transactions')],
          rows: curs.map((c) => [c, { m: r.totals[c].deposits }, { m: r.totals[c].withdrawals }, { m: r.totals[c].contributions }, { m: r.totals[c].payouts }, { m: r.totals[c].fees }, r.totals[c].count]) },
        { name: 'Ti Kanè', columns: [t('tk_name'), t('tk_currency'), t('tk_members'), t('rp_complete'), t('deposits'), t('withdrawals'), t('fee_earned'), t('tk_balance')],
          rows: r.sessions.map((s) => [s.name, s.currency, s.members, `${s.complete}/${s.members}`, { m: s.collected }, { m: s.withdrawn }, { m: s.fees }, { m: s.balance }]) },
        { name: t('tk_members'), columns: ['Ti Kanè', t('r_person'), t('tk_currency'), t('deposits'), t('fee_earned'), t('tk_balance')],
          rows: r.members.map((x) => [x.session, x.person, x.currency, `${x.done}/${x.target}`, { m: x.fees }, { m: x.balance }]) },
        { name: 'Sabotay', columns: [t('tk_name'), t('tk_currency'), t('sb_hands'), t('sb_round'), t('sb_pot'), t('rp_ctb'), t('rp_payouts'), t('fee_earned')],
          rows: r.groups.map((g) => [g.name, g.currency, g.hands, g.round, { m: g.pot }, { m: g.contributions }, { m: g.payouts }, { m: g.fees }]) },
        { name: t('transactions'), columns: [t('r_date'), t('r_no'), t('r_person'), t('r_account'), t('rp_type'), t('tk_currency'), t('tk_amount'), t('r_fee'), t('rp_effect'), t('rp_reversed')],
          rows: r.txs.map((x) => [formatDate(x.date), x.receipt, x.person, x.account, typeName(x.type), x.currency, { m: x.amount }, x.fee ? { m: x.fee } : null, { m: x.effect }, x.reversed ? t('rp_yes') : '']),
          widths: [12, 22, 24, 24, 14, 8, 14, 12, 14, 10] }
      ];
      if ((await deliver(buildXlsx(sheets), `${fileBase}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) === 'downloaded') ui.say(t('rp_saved'));
    } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); } finally { busy = false; }
  }
  async function pdf() {
    busy = true;
    try {
      const { buildPdf } = await import('../lib/export/pdf');
      const kpis: [string, string][] = curs.flatMap((c) => [[`${t('deposits')} ${c}`, m(r.totals[c].deposits, c)], [`${t('withdrawals')} ${c}`, m(r.totals[c].withdrawals, c)], [`${t('rp_ctb')} ${c}`, m(r.totals[c].contributions, c)], [`${t('fee_earned')} ${c}`, m(r.totals[c].fees, c)]] as [string, string][]);
      const blob = await buildPdf({ logoPath: auth.workspace?.logo_path, business, title: `${t('rp_title')} · ${who}`, subtitle: periodText, kpis, footer: `${t('rp_generated')} ${formatDate(today)} · Biznis Nimerik Kapital · www.biznimerik.com`,
        sections: [
          ...(r.sessions.length ? [{ heading: 'Ti Kanè', columns: [t('tk_name'), t('tk_members'), t('rp_complete'), t('deposits'), t('withdrawals'), t('fee_earned'), t('tk_balance')], right: [3, 4, 5, 6],
            rows: r.sessions.map((s) => [s.name, String(s.members), `${s.complete}/${s.members}`, m(s.collected, s.currency), m(s.withdrawn, s.currency), m(s.fees, s.currency), m(s.balance, s.currency)]) }] : []),
          ...(r.members.length ? [{ heading: t('tk_members'), columns: ['Ti Kanè', t('r_person'), t('deposits'), t('fee_earned'), t('tk_balance')], right: [3, 4],
            rows: r.members.map((x) => [x.session, x.person, `${x.done}/${x.target}`, m(x.fees, x.currency), m(x.balance, x.currency)]) }] : []),
          ...(r.groups.length ? [{ heading: 'Sabotay', columns: [t('tk_name'), t('sb_hands'), t('sb_round'), t('sb_pot'), t('rp_ctb'), t('rp_payouts'), t('fee_earned')], right: [3, 4, 5, 6],
            rows: r.groups.map((g) => [g.name, String(g.hands), g.round, m(g.pot, g.currency), m(g.contributions, g.currency), m(g.payouts, g.currency), m(g.fees, g.currency)]) }] : []),
          { heading: t('transactions'), columns: [t('r_date'), t('r_no'), t('r_person'), t('r_account'), t('rp_type'), t('tk_amount'), t('r_fee')], right: [5, 6],
            rows: r.txs.map((x) => [formatDate(x.date), x.receipt, x.person, x.account, typeName(x.type) + (x.reversed ? ` (${t('rp_reversed')})` : ''), (x.effect < 0 ? '-' : '+') + m(x.type === 'deposit' ? x.amount : Math.abs(x.effect), x.currency), x.fee ? m(x.fee, x.currency) : '']) }
        ] });
      if ((await deliver(blob, `${fileBase}.pdf`, 'application/pdf')) === 'downloaded') ui.say(t('rp_saved'));
    } catch (x) { ui.say((x as Error).message === 'open_in_browser' ? t('dl_open_browser') : t('e_generic')); } finally { busy = false; }
  }
</script>

<div style="max-width:980px">
  {#if statsAllowed}<Stats txs={txs.value} sessions={sessions.value} groups={groups.value} />
  {:else}<div class="card st-lock"><b>{t('st_title')}</b><span class="muted">{t('st_locked')}</span><a class="btn primary" href="#/billing" style="justify-self:start">{t('bl_choose')}</a></div>{/if}
  <div class="card" style="padding:14px">
    <div class="seg" role="group" aria-label={t('rp_period')}>
      {#each [['month', 'rp_this_month'], ['last', 'rp_last_month'], ['all', 'rp_all'], ['custom', 'rp_custom']] as [v, k] (v)}
        <button type="button" aria-pressed={mode === v} onclick={() => (mode = v as typeof mode)}>{t(k as Key)}</button>
      {/each}
    </div>
    {#if mode === 'custom'}<div class="row2"><label class="field"><span>{t('rp_from')}</span><input type="date" bind:value={from} /></label><label class="field"><span>{t('rp_to')}</span><input type="date" bind:value={to} /></label></div>{/if}
    <label class="field"><span>{t('r_person')}</span><select bind:value={person}><option value="">{t('rp_everyone')}</option>{#each clients.value as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
    <div class="bar"><button class="btn" disabled={busy} onclick={excel}><Icon name="download" size={16} /> Excel</button><button class="btn primary" disabled={busy} onclick={pdf}><Icon name="download" size={16} /> PDF</button></div>
  </div>

  <h2>{t('rp_summary')} · <span class="muted">{periodText}</span></h2>
  <div class="kpis">
    {#each curs as c (c)}
      <div class="card kpi"><span>{t('deposits')} {c}</span><b>{m(r.totals[c].deposits, c)}</b></div>
      <div class="card kpi"><span>{t('withdrawals')} {c}</span><b>{m(r.totals[c].withdrawals, c)}</b></div>
      <div class="card kpi"><span>{t('rp_ctb')} {c}</span><b>{m(r.totals[c].contributions, c)}</b></div>
      <div class="card kpi"><span>{t('fee_earned')} {c}</span><b class="pos">{m(r.totals[c].fees, c)}</b></div>
    {/each}
  </div>

  {#if r.sessions.length}
    <h2>Ti Kanè</h2>
    <div class="list">{#each r.sessions as s (s.name)}<div class="row"><div class="mid"><b>{s.name}</b><span>{s.members} {t('tk_members').toLowerCase()} · {t('rp_complete')} {s.complete}/{s.members} · {t('fee_earned')} {m(s.fees, s.currency)}</span></div><div class="amt">{m(s.balance, s.currency)}</div></div>{/each}</div>
  {/if}
  {#if r.groups.length}
    <h2>Sabotay</h2>
    <div class="list">{#each r.groups as g (g.name)}<div class="row"><div class="mid"><b>{g.name}</b><span>{t('sb_round')} {g.round} · {t('rp_ctb')} {m(g.contributions, g.currency)} · {t('fee_earned')} {m(g.fees, g.currency)}</span></div><div class="amt">{m(g.pot, g.currency)}</div></div>{/each}</div>
  {/if}
  <h2>{t('transactions')} ({r.txs.length})</h2>
  {#if r.txs.length}
    <div class="list">
      {#each r.txs.slice(-50).reverse() as x (x.receipt + x.date)}
        <div class="row"><div class="mid"><b>{x.person}</b><span>{typeName(x.type)} · {x.account} · {formatDate(x.date)}{#if x.reversed}<span class="tag">{t('rp_reversed')}</span>{/if}</span></div>
          <div class="amt" class:pos={x.effect > 0}>{x.effect < 0 ? '−' : '+'}{m(x.type === 'deposit' ? x.amount : Math.abs(x.effect), x.currency)}</div></div>
      {/each}
    </div>
    {#if r.txs.length > 50}<p class="muted">{t('rp_more', { n: r.txs.length - 50 })}</p>{/if}
  {:else}<div class="empty">{t('rp_empty')}</div>{/if}
</div>
