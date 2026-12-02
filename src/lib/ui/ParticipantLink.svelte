<script lang="ts">
  import Icon from './Icon.svelte';
  import Dialog from './Dialog.svelte';
  import { supabase } from '../supabase';
  import { auth } from '../state/auth.svelte';
  import { t, ui, errText } from '../state/ui.svelte';
  import { formatDate } from '../domain/dates';
  import type { Client } from '../domain/types';

  /**
   * Private read-only link for one participant. The secret is shown ONCE (the server keeps only its hash);
   * it travels in the URL #fragment, which browsers never send to any server or log.
   */
  let { client, onclose }: { client: Client | null; onclose: () => void } = $props();
  type Link = { id: string; created_at: string; expires_at: string; revoked_at: string | null; last_seen_at: string | null };
  let links = $state<Link[]>([]), url = $state(''), err = $state(''), busy = $state(false);
  const allowed = $derived(auth.plan?.participant_links ?? false);

  async function load(c: Client) {
    const { data } = await supabase.from('participant_links').select('id, created_at, expires_at, revoked_at, last_seen_at')
      .eq('client_id', c.id).is('revoked_at', null).order('created_at', { ascending: false });
    links = ((data ?? []) as Link[]).filter((l) => Date.parse(l.expires_at) > Date.now());
  }
  $effect(() => { url = ''; err = ''; links = []; if (client && ui.online && allowed) void load(client); });

  async function create() {
    if (!client) return;
    busy = true; err = '';
    try {
      const { data, error } = await supabase.rpc('create_participant_link', { p_client: client.id, p_days: 365 });
      if (error) throw error;
      url = `${location.origin}/#/p/${data as string}`;
      await load(client);
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function revoke(l: Link) {
    const { error } = await supabase.rpc('revoke_participant_link', { p_link: l.id });
    if (error) ui.say(errText(error)); else if (client) await load(client);
  }
  const message = $derived(client ? t('pl_message', { name: client.name.split(' ')[0], business: auth.workspace?.business_name ?? '' }) + '\n' + url : '');
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: auth.workspace?.business_name, text: message }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
  }
  async function copy() { try { await navigator.clipboard.writeText(url); ui.say(t('pl_copied')); } catch { ui.say(t('e_generic')); } }
</script>

<Dialog open={!!client} title={t('pl_title')} {onclose}>
  <p class="muted" style="margin:0">{client?.name} · {t('pl_help')}</p>
  {#if !allowed}
    <div class="banner warn" style="margin-top:12px">{t('e_links_not_in_plan')}</div>
    <a class="btn primary block" href="#/billing" onclick={onclose} style="text-align:center;text-decoration:none;display:block">{t('nav_billing')}</a>
  {:else if !ui.online}
    <div class="banner warn" style="margin-top:12px">{t('needs_online')}</div>
  {:else}
    {#if url}
      <div class="linkbox"><code>{url}</code></div>
      <p class="muted">{t('pl_once')}</p>
      <div class="bar"><button class="btn" type="button" onclick={copy}><Icon name="copy" size={16} /> {t('pl_copy')}</button><button class="btn primary" type="button" onclick={share}><Icon name="share" size={16} /> {t('pl_share')}</button></div>
    {:else}
      <button class="btn primary block" style="margin-top:14px" disabled={busy} onclick={create}>{busy ? t('loading') : t('pl_create')}</button>
    {/if}
    <div class="err" role="alert">{err}</div>
    {#if links.length}
      <h3 style="font-size:15px;margin-top:8px">{t('pl_active')} ({links.length})</h3>
      {#each links as l (l.id)}
        <div class="rrow"><span>{formatDate(l.created_at.slice(0, 10))} · {l.last_seen_at ? t('pl_seen', { d: formatDate(l.last_seen_at.slice(0, 10)) }) : t('pl_never')}</span>
          <button class="link" style="color:var(--err)" onclick={() => revoke(l)}>{t('pl_revoke')}</button></div>
      {/each}
    {/if}
  {/if}
  <button class="btn block" style="margin-top:14px" onclick={onclose}>{t('close')}</button>
</Dialog>
