<script lang="ts">
  import { a, type AKey } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg, dateTime, date } from './lib.svelte';

  type Row = { at: string; actor_email: string | null; action: string; entity: string; entity_id: string | null; business_name: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null };
  let rows = $state<Row[]>([]), err = $state(''), loading = $state(true), done = $state(false);
  async function load(more = false) {
    loading = true;
    try {
      const r = await rpc<Row[]>('admin_audit', { p_limit: 100, p_before: more && rows.length ? rows[rows.length - 1].at : null });
      rows = more ? [...rows, ...r] : r; done = r.length < 100;
    } catch (e) { err = errMsg(e); } finally { loading = false; }
  }
  void load();
  function what(r: Row): AKey {
    const o = r.old_data, n = r.new_data;
    switch (r.entity) {
      case 'app_settings': return 'ja_settings';
      case 'plans': return 'ja_plan_cfg';
      case 'payment_methods': return 'ja_method';
      case 'platform_admins': return r.action === 'ADMIN_ADD' ? 'ja_admin_add' : 'ja_admin_remove';
      case 'payment_requests': return r.action === 'INSERT' ? 'ja_pay_new' : n?.status === 'approved' ? 'ja_pay_ok' : n?.status === 'rejected' ? 'ja_pay_no' : 'ja_other';
      case 'workspaces':
        if (o && n && o.suspended !== n.suspended) return n.suspended ? 'ja_suspend' : 'ja_unsuspend';
        if (o && n && (o.plan !== n.plan || o.plan_expires_at !== n.plan_expires_at || o.trial_ends_at !== n.trial_ends_at)) return 'ja_plan';
        if (o && n && o.admin_message !== n.admin_message) return 'ja_message';
        return 'ja_profile';
    }
    return 'ja_other';
  }
  const fmt = (v: unknown) => (v === null || v === undefined || v === '' ? '∅' : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? date(v) : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const SKIP = new Set(['id', 'updated_at', 'updated_by', 'created_at', 'created_by', 'reviewed_at', 'reviewed_by', 'workspace_id', 'owner_id', 'proof_path', 'sort']);
  function diff(r: Row) {
    const o = r.old_data ?? {}, n = r.new_data ?? {};
    if (!r.old_data) return Object.entries(n).filter(([k]) => !SKIP.has(k) && ['plan', 'months', 'amount_htg', 'method', 'transaction_ref'].includes(k)).map(([k, v]) => ({ k, o: '', n: fmt(v) }));
    return Object.keys(n).filter((k) => !SKIP.has(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k])).map((k) => ({ k, o: fmt(o[k]), n: fmt(n[k]) }));
  }
  const target = (r: Row) => r.business_name ?? (r.entity === 'plans' ? String(r.new_data?.code ?? '').toUpperCase() : r.entity === 'payment_methods' ? String(r.new_data?.label ?? '') : '');
</script>

<p class="panel-help" style="margin:0 0 14px">{a('j_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}
<div class="tbl-wrap">
  {#if loading && !rows.length}<div class="empty2">{a('loading')}</div>
  {:else if !rows.length}<div class="empty2">{a('j_none')}</div>
  {:else}
    <table class="tbl cards">
      <thead><tr><th>{a('j_when')}</th><th>{a('j_what')}</th><th>{a('j_target')}</th><th>{a('j_who')}</th></tr></thead>
      <tbody>
        {#each rows as r, ri (ri)}
          <tr style="--r:{Math.min(ri, 12) * 30}">
            <td data-label={a('j_when')} class="nw">{dateTime(r.at)}</td>
            <td class="main"><b>{a(what(r))}</b>{#each diff(r).slice(0, 6) as c (c.k)}<div class="chg">{c.k}: {#if c.o}<s>{c.o}</s> → {/if}{c.n}</div>{/each}</td>
            <td data-label={a('j_target')}>{#if r.entity === 'workspaces' || r.entity === 'payment_requests'}{#if r.entity_id && r.entity === 'workspaces'}<a href="#/admin/businesses/{r.entity_id}">{target(r)}</a>{:else}{target(r)}{/if}{:else}{target(r)}{/if}</td>
            <td data-label={a('j_who')}>{r.actor_email ?? a('d_system')}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if !done}<div class="tbl-foot"><span style="flex:1"></span><button type="button" class="abtn sm" disabled={loading} onclick={() => load(true)}><AIcon name="more" size={16} />{a('j_more')}</button></div>{/if}
  {/if}
</div>
