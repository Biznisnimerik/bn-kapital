<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte';
  import { auth } from '../lib/state/auth.svelte';
  import { live } from '../lib/data/live.svelte';
  import { t, ui, errText } from '../lib/state/ui.svelte';
  import { ctx } from '../lib/state/ctx';
  import { addClient, setClientStatus } from '../lib/data/repo';
  import Dialog from '../lib/ui/Dialog.svelte';
  import ParticipantLink from '../lib/ui/ParticipantLink.svelte';
  import type { Client, SabotayHand, TikaneMember } from '../lib/domain/types';
  const clients = live(() => auth.db!.clients.orderBy('name').filter((c) => !c.erased_at).toArray(), [] as Client[]);
  const members = live(() => auth.db!.members.toArray(), [] as TikaneMember[]);
  const hands = live(() => auth.db!.hands.toArray(), [] as SabotayHand[]);
  let q = $state(''), open = $state(false), busy = $state(false), err = $state('');
  let f = $state({ name: '', phone: '', address: '', note: '' });
  let linkFor = $state<Client | null>(null);
  const list = $derived(clients.value.filter((c) => { const s = q.trim().toLowerCase(); return !s || c.name.toLowerCase().includes(s) || (c.phone ?? '').includes(s); }));
  function show() { f = { name: '', phone: '', address: '', note: '' }; err = ''; open = true; }
  async function add(e: SubmitEvent) {
    e.preventDefault(); busy = true; err = '';
    try { await addClient(ctx(), f); open = false; } catch (x) { err = errText(x); } finally { busy = false; }
  }
  async function toggle(c: Client) { try { await setClientStatus(ctx(), c.id, c.status === 'active' ? 'suspended' : 'active'); } catch (x) { ui.say(errText(x)); } }
</script>

<div class="toolbar"><input type="search" placeholder={t('search')} bind:value={q} /><button class="btn primary" style="flex:none" onclick={show}>+ {t('new_person')}</button></div>
{#if list.length}
  <div class="list">
    {#each list as c (c.id)}
      <div class="row prow">
        <div class="ic">{c.name.slice(0, 1).toUpperCase()}</div>
        <a class="mid plink" href={`#/people/${c.id}`}><b>{c.name}{#if c.status === 'suspended'}<span class="badge off">{t('status_suspended')}</span>{/if}</b>
          <span>{c.phone ? c.phone + ' · ' : ''}Ti Kanè {members.value.filter((m) => m.client_id === c.id).length} · Sabotay {hands.value.filter((h) => h.client_id === c.id).length} {t('sb_hands').toLowerCase()}</span></a>
        <div class="ractions"><button class="btn sm icon-btn" aria-label={t('pl_title')} title={t('pl_title')} onclick={() => (linkFor = c)}><Icon name="link" /></button>
        <button class="btn sm" onclick={() => toggle(c)}>{c.status === 'active' ? t('suspend') : t('reactivate')}</button></div>
      </div>
    {/each}
  </div>
{:else}<div class="empty">{clients.value.length ? t('no_match') : t('no_people')}</div>{/if}

<Dialog {open} title={t('new_person')} onclose={() => (open = false)}>
  <form onsubmit={add} novalidate>
    <label class="field"><span>{t('person_name')}</span><input bind:value={f.name} maxlength="60" /></label>
    <label class="field"><span>{t('phone')}</span><input type="tel" inputmode="tel" bind:value={f.phone} maxlength="20" /></label>
    <label class="field"><span>{t('address_opt')}</span><input bind:value={f.address} maxlength="160" autocomplete="street-address" /></label>
    <label class="field"><span>{t('note')}</span><textarea bind:value={f.note} maxlength="300"></textarea></label>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (open = false)}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
  </form>
</Dialog>

<ParticipantLink client={linkFor} onclose={() => (linkFor = null)} />
