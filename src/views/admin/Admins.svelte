<script lang="ts">
  import { ui } from '../../lib/state/ui.svelte';
  import { auth } from '../../lib/state/auth.svelte';
  import { a } from './i18n';
  import AIcon from './AIcon.svelte';
  import { rpc, errMsg } from './lib.svelte';

  let admins = $state<{ user_id: string; email: string | null }[]>([]), email = $state(''), busy = $state(false), err = $state(''), armed = $state<string | null>(null);
  async function load() { try { admins = await rpc('admin_list_admins'); } catch (e) { err = errMsg(e); } }
  void load();
  async function add(e: SubmitEvent) {
    e.preventDefault(); if (!email.trim()) return;
    busy = true;
    try { await rpc('admin_add_admin', { p_email: email.trim() }); email = ''; ui.say(a('saved')); await load(); } catch (x) { ui.say(errMsg(x)); } finally { busy = false; }
  }
  async function remove(id: string) {
    if (armed !== id) { armed = id; return; }
    busy = true;
    try { await rpc('admin_remove_admin', { p_user: id }); armed = null; ui.say(a('saved')); await load(); } catch (x) { ui.say(errMsg(x)); } finally { busy = false; }
  }
</script>

<p class="panel-help" style="margin:0 0 14px">{a('a_help')}</p>
{#if err}<div class="al bad">{err}</div>{/if}
<div class="tbl-wrap" style="max-width:720px">
  <table class="tbl">
    <tbody>
      {#each admins as x (x.user_id)}
        <tr><td class="main"><b>{x.email ?? x.user_id}</b>{#if x.user_id === auth.session?.user.id}<small>{a('a_you')}</small>{/if}</td>
          <td class="r">{#if x.user_id !== auth.session?.user.id}
            <button type="button" class="abtn sm bad" class:solid={armed === x.user_id} disabled={busy || admins.length <= 1} onclick={() => remove(x.user_id)}>{armed === x.user_id ? a('a_confirm', { email: x.email ?? '' }) : a('a_remove')}</button>{/if}</td></tr>
      {/each}
    </tbody>
  </table>
</div>
<form class="toolbar2" style="margin-top:14px;max-width:720px" onsubmit={add}>
  <input class="grow" type="email" bind:value={email} placeholder={a('a_email')} aria-label={a('a_email')} autocomplete="off" />
  <button class="abtn pri" disabled={busy}><AIcon name="plus" size={16} />{a('a_add')}</button>
</form>
