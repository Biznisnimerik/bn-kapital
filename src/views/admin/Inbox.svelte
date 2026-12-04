<script lang="ts">
  import { supabase } from '../../lib/supabase';
  import { router } from '../../lib/router.svelte';
  import { locale } from '../../lib/state/ui.svelte';
  import Chat, { type ChatItem } from '../../lib/ui/Chat.svelte';
  import { a } from './i18n';
  import { rpc, errMsg, dateTime } from './lib.svelte';
  import AIcon from './AIcon.svelte';

  /** Conversations with the businesses (plan reminders, support). The team and client conversations stay private to each business. */
  type Line = { ws: string; biz: string; plan: string; body: string; sender_kind: string; at: string };
  let lines = $state<Line[]>([]), err = $state(''), q = $state('');
  let thread = $state<ChatItem[]>([]), bizName = $state('');
  const ws = $derived(router.query.get('ws'));
  async function load() { try { lines = await rpc<Line[]>('admin_inbox', { p_limit: 300 }); err = ''; } catch (e) { err = errMsg(e); } }
  async function loadThread(id: string) {
    const { data, error } = await supabase.from('messages').select('id,sender_kind,sender_name,body,created_at').eq('workspace_id', id).eq('channel', 'admin').order('created_at').limit(300);
    if (error) { err = errMsg(error); return; }
    thread = (data ?? []).map((m) => ({ id: m.id, mine: m.sender_kind !== 'staff', name: m.sender_name, body: m.body, at: m.created_at, system: m.sender_kind === 'system' }));
    bizName = lines.find((l) => l.ws === id)?.biz ?? (await supabase.from('workspaces').select('business_name').eq('id', id).maybeSingle()).data?.business_name ?? '';
  }
  void load();
  $effect(() => { if (ws) void loadThread(ws); });
  $effect(() => { const t = setInterval(() => { void load(); if (ws) void loadThread(ws); }, 30_000); return () => clearInterval(t); });
  async function send(body: string) {
    if (!ws) return;
    try { await rpc('admin_msg_send', { p_ws: ws, p_body: body }); } catch (e) { throw new Error(errMsg(e)); }
    await Promise.all([loadThread(ws), load()]);
  }
  const shown = $derived(q.trim() ? lines.filter((l) => l.biz.toLowerCase().includes(q.trim().toLowerCase())) : lines);
</script>

<p class="panel-help" style="margin:0 0 14px">{a('in_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}

{#if ws}
  <div class="in-head"><a class="abtn sm" href="#/admin/inbox">← {a('in_all')}</a>
    <b>{bizName}</b><span class="sp"></span><a class="abtn sm" href="#/admin/businesses/{ws}">{a('in_open_biz')}</a></div>
  <div class="panel" style="padding:14px">
    <Chat items={thread} onsend={send} loc={locale()} placeholder={a('in_write')} sendLabel={a('d_send')} emptyLabel={a('in_empty')} />
    <div class="in-quick">
      <span class="muted">{a('in_quick')}</span>
      <button type="button" class="abtn sm" onclick={() => send(a('in_tpl_plan'))}>{a('in_reminder')}</button>
    </div>
  </div>
{:else}
  <input class="in-q" type="search" bind:value={q} placeholder={a('in_search')} aria-label={a('in_search')} />
  <div class="in-list">
    {#each shown as l (l.ws)}
      <a class="panel in-row" href="#/admin/inbox?ws={l.ws}">
        <span class="in-mid"><b>{l.biz}</b><small>{l.sender_kind === 'staff' ? '' : a('in_us') + ': '}{l.body}</small></span>
        <span class="in-end"><small>{dateTime(l.at)}</small>{#if l.sender_kind === 'staff'}<span class="cnt">{a('in_waiting')}</span>{/if}</span>
      </a>
    {:else}<div class="panel" style="padding:18px">{a('in_none')}</div>{/each}
  </div>
{/if}

<style>
  .in-head{display:flex;align-items:center;gap:10px;margin-bottom:10px}
  .in-head .sp,.sp{flex:1}
  .in-quick{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
  .in-q{width:100%;margin-bottom:10px}
  .in-list{display:grid;gap:8px}
  .in-row{display:flex;gap:12px;align-items:center;padding:12px 14px;text-decoration:none;color:inherit}
  .in-mid{flex:1;min-width:0;display:flex;flex-direction:column}
  .in-mid small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.75}
  .in-end{display:flex;flex-direction:column;align-items:flex-end;gap:4px;opacity:.9}
</style>
