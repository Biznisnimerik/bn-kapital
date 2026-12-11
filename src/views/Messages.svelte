<script lang="ts">
  import { onMount } from 'svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { router } from '../lib/router.svelte';
  import { t, ui, errText, locale } from '../lib/state/ui.svelte';
  import { inbox, threadKey, type Msg } from '../lib/state/inbox.svelte';
  import { enablePush, pushActive, pushPermission } from '../lib/push';
  import Chat, { type ChatItem } from '../lib/ui/Chat.svelte';
  import type { Client } from '../lib/domain/types';

  // #/messages · #/messages/team · #/messages/admin · #/messages/c/<client id>
  const tab = $derived(router.segs[1] === 'c' || router.segs[1] === 'clients' ? 'clients' : router.segs[1] === 'admin' ? 'admin' : 'team');
  const clientId = $derived(router.segs[1] === 'c' ? router.segs[2] ?? null : null);
  const key = $derived(clientId ? `c:${clientId}` : tab === 'clients' ? null : tab);
  const clients = live(() => auth.db!.clients.orderBy('name').toArray(), [] as Client[]);
  const cname = (id: string | null) => clients.value.find((c) => c.id === id)?.name ?? '…';
  const canAdmin = $derived(auth.role === 'owner' || auth.role === 'manager');
  const canClient = $derived(auth.role !== 'viewer');

  // client conversations: those with messages first (latest on top), then every active client to start one
  const threads = $derived.by(() => {
    const last = new Map<string, Msg>();
    for (const m of inbox.msgs) if (m.channel === 'client' && m.client_id) last.set(m.client_id, m);
    return [...last.entries()].sort((a, b) => b[1].created_at.localeCompare(a[1].created_at));
  });
  let pick = $state('');
  const others = $derived(clients.value.filter((c) => c.status === 'active' && !threads.some(([id]) => id === c.id)));

  const items = $derived<ChatItem[]>(key ? inbox.thread(key).map((m) => ({ id: m.id, mine: inbox.ours(m) && (m.channel !== 'team' || inbox.mine(m)), name: m.sender_name, body: m.body, at: m.created_at, system: m.sender_kind === 'system' })) : []);
  $effect(() => { if (key) { void items.length; inbox.markSeen(key); } });

  let push = $state<'on' | 'off' | 'denied' | 'unsupported'>('off'), pushBusy = $state(false);
  onMount(async () => {
    inbox.start(); void inbox.load();
    const p = pushPermission();
    push = p === 'unsupported' ? 'unsupported' : p === 'denied' ? 'denied' : (await pushActive()) ? 'on' : 'off';
  });
  async function turnOn() {
    pushBusy = true;
    try { await enablePush(); push = 'on'; ui.say(t('msg_push_on')); }
    catch (x) { const m = String((x as Error).message); push = m === 'push_denied' ? 'denied' : m === 'push_unsupported' ? 'unsupported' : push; ui.say(m.startsWith('push_') ? t(`msg_${m}` as 'msg_push_denied') : errText(x)); }
    finally { pushBusy = false; }
  }
  async function send(body: string) {
    try { await inbox.send(clientId ? 'client' : (tab as 'team' | 'admin'), clientId, body); }
    catch (x) { throw new Error(errText(x)); }
  }
  const go = (p: string) => router.go(p);
</script>

<div class="msgp">
  {#if push !== 'on' && push !== 'unsupported'}
    <div class="card pushc">
      <div><b>{t('msg_push_title')}</b><small class="muted">{push === 'denied' ? t('msg_push_denied') : t('msg_push_help')}</small></div>
      {#if push === 'off'}<button class="btn primary sm" disabled={pushBusy || !ui.online} onclick={turnOn}>{t('msg_push_btn')}</button>{/if}
    </div>
  {/if}

  <div class="tabs" role="tablist">
    {#each [['team', '/messages/team', 'msg_team'], ['admin', '/messages/admin', 'msg_admin'], ['clients', '/messages/clients', 'msg_clients']] as [id, href, label] (id)}
      {@const n = id === 'clients' ? threads.reduce((s, [cid]) => s + inbox.unread(`c:${cid}`), 0) : inbox.unread(id)}
      <button role="tab" aria-selected={tab === id} class:on={tab === id} onclick={() => go(href)}>
        {t(label as 'msg_team')}{#if n}<span class="badge" aria-label={t('msg_unread', { n })}>{n}</span>{/if}
      </button>
    {/each}
  </div>

  {#if !ui.online}<div class="banner warn">{t('needs_online')}</div>{/if}
  {#if inbox.error}<div class="banner warn" role="alert">{inbox.error}</div>{/if}

  {#if tab === 'clients' && !clientId}
    <p class="muted">{t('msg_clients_help')}</p>
    {#if canClient}
      <div class="start">
        <select bind:value={pick} aria-label={t('msg_new_client')}><option value="" disabled>{t('msg_new_client')}</option>{#each others as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select>
        <button class="btn primary" disabled={!pick} onclick={() => { go(`/messages/c/${pick}`); pick = ''; }}>{t('msg_open')}</button>
      </div>
    {/if}
    <div class="list">
      {#each threads as [cid, m] (cid)}
        {@const n = inbox.unread(`c:${cid}`)}
        <button class="row trow" onclick={() => go(`/messages/c/${cid}`)}>
          <span class="av" aria-hidden="true">{cname(cid).slice(0, 1).toUpperCase()}</span>
          <span class="mid"><b>{cname(cid)}</b><small class="muted">{m.sender_kind === 'client' ? '' : `${t('msg_you')}: `}{m.body}</small></span>
          <span class="end"><small class="muted">{new Date(m.created_at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}</small>{#if n}<span class="badge">{n}</span>{/if}</span>
        </button>
      {:else}<div class="empty">{t('msg_no_clients')}</div>{/each}
    </div>
  {:else}
    {#if clientId}<button class="btn sm back" onclick={() => go('/messages/clients')}>← {cname(clientId)}</button><p class="muted small">{t('msg_client_note')}</p>{/if}
    {#if tab === 'admin'}<p class="muted small">{t('msg_admin_help')}</p>{/if}
    {#if tab === 'team' && !clientId}<p class="muted small">{t('msg_team_help')}</p>{/if}
    <Chat {items} onsend={send} loc={locale()}
      canSend={ui.online && (clientId ? canClient : tab === 'admin' ? canAdmin : true)}
      locked={tab === 'admin' && !canAdmin ? t('msg_admin_locked') : clientId && !canClient ? t('e_role_forbidden') : ''}
      placeholder={t('msg_write')} sendLabel={t('msg_send')} emptyLabel={t('msg_empty')} />
  {/if}
</div>

<style>
  .msgp{max-width:720px;display:flex;flex-direction:column;gap:12px}
  .pushc{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px}
  .pushc div{display:flex;flex-direction:column}
  .tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}
  .tabs button{flex:1;min-height:44px;border-radius:12px;border:1px solid var(--line);background:none;color:inherit;font:inherit;font-weight:600;display:flex;gap:6px;align-items:center;justify-content:center;white-space:nowrap;padding:0 12px;transition:background-color .15s ease,border-color .15s ease}
  .tabs button.on{background:var(--accent-soft, rgba(29,79,145,.12));border-color:var(--accent, currentColor)}
  .badge{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--danger, #c0392b);color:#fff;font-size:.72rem;font-weight:700;display:inline-grid;place-items:center}
  .start{display:flex;gap:8px}
  .start select{flex:1}
  .trow{display:flex;align-items:center;gap:12px;padding:12px 14px;width:100%;text-align:left}
  .trow .mid{flex:1;min-width:0;display:flex;flex-direction:column}
  .trow .mid small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .trow .end{display:flex;flex-direction:column;align-items:flex-end;gap:4px}
  .av{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--soft, rgba(127,127,127,.12));font-weight:700;flex:none}
  .back{align-self:flex-start}
  .small{font-size:.88rem;margin:0}
</style>
