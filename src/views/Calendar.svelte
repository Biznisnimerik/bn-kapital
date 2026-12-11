<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, locale } from '../lib/state/ui.svelte';
  import { MONTHS, WEEKDAYS } from '../lib/i18n/calendar';
  import { dueEvents, groupByDate, daysInMonth, firstWeekday } from '../lib/domain/calendar';
  import { haitiParts, haitiToday, formatDate } from '../lib/domain/dates';
  import { formatMoney } from '../lib/domain/money';
  import { router } from '../lib/router.svelte';
  import type { Client, SabotayGroup, SabotayHand, TikaneMember, TikaneSession, Transaction } from '../lib/domain/types';
  import type { Key } from '../lib/i18n';

  const txs = live(() => auth.db!.transactions.toArray(), [] as Transaction[]);
  const sessions = live(() => auth.db!.sessions.toArray(), [] as TikaneSession[]);
  const members = live(() => auth.db!.members.toArray(), [] as TikaneMember[]);
  const clients = live(() => auth.db!.clients.toArray(), [] as Client[]);
  const groups = live(() => auth.db!.groups.toArray(), [] as SabotayGroup[]);
  const hands = live(() => auth.db!.hands.toArray(), [] as SabotayHand[]);

  let now = $state(Date.now());
  $effect(() => { const id = setInterval(() => (now = Date.now()), 1000); return () => clearInterval(id); });
  const z2 = (n: number) => String(n).padStart(2, '0');
  const hp = $derived(haitiParts(now));
  const today = $derived(haitiToday(now));
  const h0 = haitiParts();
  let cy = $state(h0.year), cm = $state(h0.month - 1), sel = $state(haitiToday());

  const first = $derived(firstWeekday(cy, cm)), dim = $derived(daysInMonth(cy, cm));
  const key = (d: number) => `${cy}-${z2(cm + 1)}-${z2(d)}`;
  const txByDay = $derived(groupByDate(txs.value.map((x) => ({ x, date: haitiToday(Date.parse(x.occurred_at)) }))));
  const dues = $derived(dueEvents({ sessions: sessions.value, members: members.value, clients: clients.value, txs: txs.value, groups: groups.value, hands: hands.value, today }));
  const dueByDay = $derived(groupByDate(dues));
  const dayTx = $derived([...(txByDay.get(sel) ?? [])].sort((a, b) => b.x.occurred_at.localeCompare(a.x.occurred_at)));
  const dayDue = $derived(dueByDay.get(sel) ?? []);
  const wd = $derived(new Date(Date.UTC(hp.year, hp.month - 1, hp.day)).getUTCDay());
  const name = (id: string) => clients.value.find((c) => c.id === id)?.name ?? '';
  function move(n: number) { let m = cm + n, y = cy; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } cm = m; cy = y; }
  function toToday() { cy = hp.year; cm = hp.month - 1; sel = today; }
</script>

<div class="cal">
  <section class="hero-card">
    <div class="lbl" style="margin:0">{t('cal_tz')} · America/Port-au-Prince</div>
    <div class="big clock" aria-live="off">{z2(hp.hour)}:{z2(hp.minute)}<span>:{z2(hp.second)}</span></div>
    <div style="color:#c9d6ec;font-size:14px">{WEEKDAYS[ui.lang].long[wd]} {hp.day} {MONTHS[ui.lang][hp.month - 1]} {hp.year}</div>
  </section>

  <section class="cal-month">
    <div class="cal-head">
      <button type="button" aria-label={t('cal_prev')} onclick={() => move(-1)}>‹</button>
      <button type="button" class="link" style="text-decoration:none;font-size:16px;color:var(--ink)" onclick={toToday}><b>{MONTHS[ui.lang][cm]} {cy}</b></button>
      <button type="button" aria-label={t('cal_next')} onclick={() => move(1)}>›</button>
    </div>
    <div class="cal-grid cal-wd">{#each WEEKDAYS[ui.lang].short as w}<span>{w}</span>{/each}</div>
    <div class="cal-grid">
      {#each Array(first) as _, i (i)}<span></span>{/each}
      {#each Array.from({ length: dim }, (_, i) => i + 1) as d (d)}
        {@const k = key(d)}
        {@const dd = dueByDay.get(k)}
        <button type="button" class="day" class:today={k === today} class:sel={k === sel} data-date={k} aria-pressed={k === sel} aria-label={formatDate(k)} onclick={() => (sel = k)}>
          {d}
          <span class="dots">{#if txByDay.has(k)}<i></i>{/if}{#if dd}<i class="due" class:late={dd.some((e) => e.late)}></i>{/if}</span>
        </button>
      {/each}
    </div>
    <div class="legend"><span><i></i>{t('cal_leg_tx')}</span><span><i class="due"></i>{t('cal_leg_due')}</span><span><i class="late"></i>{t('cal_leg_late')}</span></div>
  </section>

  <section class="cal-day">
    <h2 style="margin-top:0">{formatDate(sel)}{#if sel === today}<span class="badge">{t('cal_today')}</span>{/if}</h2>
    {#if dayDue.length || dayTx.length}
      <div class="list">
        {#each dayDue as e, i (e.href + e.n + e.person + i)}
          <button class="row" onclick={() => router.go(e.href)}>
            <div class="ic" style="background:#f6e7b8;color:#7a5200">{e.kind === 'deposit' ? '↓' : '★'}</div>
            <div class="mid"><b>{e.person}{#if e.late}<span class="tag" style="color:var(--err)">{t('tk_late')}</span>{/if}</b>
              <span>{e.kind === 'deposit' ? t('cal_deposit', { n: e.n }) : `${t('cal_round', { n: e.n, total: e.total })} · ${t('cal_receives')}`} · {e.label}</span></div>
          </button>
        {/each}
        {#each dayTx as { x } (x.id)}
          <button class="row" onclick={() => (ui.receiptRef = x.client_ref ?? x.id)}>
            <div class="ic" class:o={x.type === 'withdrawal' || x.type === 'payout'} class:r={x.type === 'reversal'}>{x.effect_cents < 0 ? '↑' : '↓'}</div>
            <div class="mid"><b>{name(x.client_id)}</b><span>{t(`tx_${x.type}` as Key)} · {z2(haitiParts(Date.parse(x.occurred_at)).hour)}:{z2(haitiParts(Date.parse(x.occurred_at)).minute)}{#if x.sync === 'pending'}<span class="tag">{t('pending')}</span>{/if}</span></div>
            <div class="amt" class:pos={x.effect_cents > 0}>{x.effect_cents < 0 ? '−' : '+'}{formatMoney(Math.abs(x.effect_cents), x.currency, locale())}</div>
          </button>
        {/each}
      </div>
    {:else}<div class="empty">{t('cal_none')}</div>{/if}
  </section>
</div>
