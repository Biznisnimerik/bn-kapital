<script lang="ts">
  import { a, type AKey } from './i18n';
  import { rpc, errMsg, dateTime, pct, exportCsv } from './lib.svelte';

  /** Survey answers left after a finished cycle (businesses and their clients). Clients stay anonymous. */
  type Row = { id: string; created_at: string; business: string; source: 'business' | 'client'; trigger: string; rating: number; recommend: number | null; comment: string; lang: string };
  let rows = $state<Row[]>([]), err = $state(''), loading = $state(true), who = $state<'all' | 'business' | 'client'>('all');
  async function load() {
    loading = true; err = '';
    try { rows = await rpc<Row[]>('admin_feedback', { p_source: null, p_limit: 1000 }); } catch (e) { err = errMsg(e); } finally { loading = false; }
  }
  void load();
  const shown = $derived(who === 'all' ? rows : rows.filter((r) => r.source === who));
  const avg = $derived(shown.length ? shown.reduce((s, r) => s + r.rating, 0) / shown.length : 0);
  const nps = $derived.by(() => {
    const v = shown.filter((r) => r.recommend !== null).map((r) => r.recommend as number);
    if (!v.length) return null;
    return pct(v.filter((x) => x >= 9).length, v.length) - pct(v.filter((x) => x <= 6).length, v.length);
  });
  const dist = $derived([5, 4, 3, 2, 1].map((s) => ({ s, n: shown.filter((r) => r.rating === s).length })));
  const comments = $derived(shown.filter((r) => r.comment).length);
  const csv = () => exportCsv('sondaj', [a('fb_when'), a('fb_business'), a('fb_who'), a('fb_cycle'), a('fb_stars'), a('fb_nps'), a('fb_comment')],
    shown.map((r) => [r.created_at, r.business, a(`fb_src_${r.source}` as AKey), a(`fb_tr_${r.trigger}` as AKey), r.rating, r.recommend, r.comment]));
</script>

<p class="panel-help" style="margin:0 0 14px">{a('fb_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}

<div class="fb-top">
  <div class="seg" role="group" aria-label={a('fb_who')}>
    {#each ['all', 'business', 'client'] as const as k (k)}<button type="button" aria-pressed={who === k} onclick={() => (who = k)}>{a(`fb_f_${k}`)}</button>{/each}
  </div>
  <button class="btn sm" type="button" disabled={!shown.length} onclick={csv}>{a('fb_export')}</button>
</div>

<div class="fb-kpis">
  <div class="kpi"><span>{a('fb_answers')}</span><b>{shown.length}</b><small>{a('fb_with_comment', { n: comments })}</small></div>
  <div class="kpi"><span>{a('fb_avg')}</span><b>{shown.length ? avg.toFixed(1) : '0'} <small>/ 5</small></b><small class="stars" aria-hidden="true">{'★'.repeat(Math.round(avg))}{'☆'.repeat(5 - Math.round(avg))}</small></div>
  <div class="kpi"><span>{a('fb_nps')}</span><b>{nps === null ? '·' : nps > 0 ? `+${nps}` : nps}</b><small>{a('fb_nps_help')}</small></div>
  <div class="kpi dist"><span>{a('fb_dist')}</span>
    {#each dist as d (d.s)}<div class="bar"><i>{d.s}★</i><em><u style="width:{pct(d.n, shown.length)}%"></u></em><i>{d.n}</i></div>{/each}
  </div>
</div>

<div class="tbl-wrap">
  {#if loading && !rows.length}<div class="empty2">{a('loading')}</div>
  {:else if !shown.length}<div class="empty2">{a('fb_none')}</div>
  {:else}
    <table class="tbl cards">
      <thead><tr><th>{a('fb_when')}</th><th>{a('fb_comment')}</th><th>{a('fb_stars')}</th><th>{a('fb_business')}</th></tr></thead>
      <tbody>
        {#each shown as r, ri (r.id)}
          <tr style="--r:{Math.min(ri, 12) * 30}">
            <td data-label={a('fb_when')} class="nw">{dateTime(r.created_at)}</td>
            <td class="main"><b>{a(`fb_tr_${r.trigger}` as AKey)}</b> <span class="tag">{a(`fb_src_${r.source}` as AKey)}</span>
              {#if r.comment}<div class="cmt">{r.comment}</div>{/if}</td>
            <td data-label={a('fb_stars')} class="nw"><span class="stars">{'★'.repeat(r.rating)}<span class="off">{'★'.repeat(5 - r.rating)}</span></span>{#if r.recommend !== null}<div class="sub">{a('fb_nps_short')} {r.recommend}/10</div>{/if}</td>
            <td data-label={a('fb_business')}>{r.business}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<style>
  .fb-top{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
  .seg{display:inline-flex;border:1.5px solid var(--a-line,var(--line));border-radius:999px;padding:3px;gap:2px}
  .seg button{border:0;background:none;color:inherit;font:inherit;font-weight:600;font-size:13.5px;padding:7px 14px;border-radius:999px;cursor:pointer}
  .seg button[aria-pressed='true']{background:var(--a-accent,var(--ok));color:#fff}
  .fb-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-bottom:16px}
  .kpi{border:1px solid var(--a-line,var(--line));border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:4px;background:var(--a-card,var(--card))}
  .kpi span{font-size:13px;font-weight:600;opacity:.75}
  .kpi b{font-size:26px;letter-spacing:-.01em}
  .kpi b small{font-size:14px;opacity:.6}
  .kpi small{font-size:12.5px;opacity:.7}
  .stars{color:#d4a72c;letter-spacing:1px}
  .stars .off{color:currentColor;opacity:.18}
  .dist .bar{display:grid;grid-template-columns:28px 1fr 28px;align-items:center;gap:6px;font-size:12.5px}
  .dist i{font-style:normal;opacity:.8}
  .dist i:last-child{text-align:right}
  .dist em{height:7px;border-radius:9px;background:color-mix(in srgb,currentColor 10%,transparent);overflow:hidden}
  .dist u{display:block;height:100%;background:#d4a72c;border-radius:9px}
  .cmt{margin-top:6px;font-size:14px;line-height:1.55;white-space:pre-wrap;max-width:60ch}
  .tag{font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,currentColor 9%,transparent);margin-left:4px}
  .sub{font-size:12px;opacity:.7;margin-top:2px}
</style>
