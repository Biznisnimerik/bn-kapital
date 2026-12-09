<script lang="ts">
  import { a } from './i18n';
  import { rpc, errMsg, dateTime } from './lib.svelte';

  /** Account deletion requests (Google Play rule). Private: only platform admins see the email and the reason.
   *  Delete the data first (business file, or the auth account), then mark the request as done. */
  type Row = { id: string; user_id: string; email: string; workspace_id: string | null; business_name: string | null; role: string | null; reason: string; created_at: string; closed_at: string | null; closed_how: 'done' | 'cancelled' | null };
  let rows = $state<Row[]>([]), err = $state(''), loading = $state(true), openOnly = $state(true), busy = $state('');
  async function load() {
    loading = true; err = '';
    try { rows = await rpc<Row[]>('admin_deletion_requests', { p_open_only: openOnly }); } catch (e) { err = errMsg(e); } finally { loading = false; }
  }
  void load();
  async function done(r: Row) {
    busy = r.id;
    try { await rpc('admin_close_deletion_request', { p_id: r.id }); await load(); } catch (e) { err = errMsg(e); } finally { busy = ''; }
  }
  const who = (r: Row) => (r.role === 'owner' ? a('dl_owner') : r.workspace_id ? a('dl_member') : a('dl_nobiz'));
</script>

<p class="panel-help" style="margin:0 0 14px">{a('dl_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}

<div class="fb-top">
  <div class="seg" role="group" aria-label={a('nav_deletions')}>
    <button type="button" aria-pressed={openOnly} onclick={() => { openOnly = true; void load(); }}>{a('dl_open')}</button>
    <button type="button" aria-pressed={!openOnly} onclick={() => { openOnly = false; void load(); }}>{a('dl_all')}</button>
  </div>
</div>

<div class="tbl-wrap">
  {#if loading && !rows.length}<div class="empty2">{a('loading')}</div>
  {:else if !rows.length}<div class="empty2">{a('dl_none')}</div>
  {:else}
    <table class="tbl cards">
      <thead><tr><th>{a('fb_when')}</th><th>{a('dl_account')}</th><th>{a('fb_business')}</th><th></th></tr></thead>
      <tbody>
        {#each rows as r, ri (r.id)}
          <tr style="--r:{Math.min(ri, 12) * 30}">
            <td data-label={a('fb_when')} class="nw">{dateTime(r.created_at)}</td>
            <td class="main"><b>{r.email || '·'}</b> <span class="tag">{who(r)}</span>
              {#if r.reason}<div class="cmt">{r.reason}</div>{/if}</td>
            <td data-label={a('fb_business')}>{#if r.workspace_id}<a href={`#/admin/businesses/${r.workspace_id}`}>{r.business_name ?? '·'}</a>{:else}·{/if}</td>
            <td class="nw">{#if r.closed_at}<span class="tag">{r.closed_how === 'cancelled' ? a('dl_cancelled') : a('dl_done')}</span>
              {:else}<button class="btn sm" type="button" disabled={busy === r.id} onclick={() => done(r)}>{a('dl_mark')}</button>{/if}</td>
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
  .cmt{margin-top:6px;font-size:14px;line-height:1.55;white-space:pre-wrap;max-width:60ch}
  .tag{font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,currentColor 9%,transparent);margin-left:4px}
</style>
