<script lang="ts">
  import Icon from './Icon.svelte';
  import { onMount } from 'svelte';
  import { t } from '../state/ui.svelte';
  import { lock, PIN_MAX_FAILS } from '../state/lock.svelte';

  /** PIN keypad + device unlock (fingerprint / Face ID / pattern). `verify` returns true when accepted. */
  let { onok, verify, title }: { onok: () => void; verify: 'unlock' | 'confirm'; title: string } = $props();
  let pin = $state(''), err = $state(''), busy = $state(false), shake = $state(false);
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];

  async function bio() {
    if (busy) return; busy = true; err = '';
    const ok = verify === 'unlock' ? await lock.unlockBio() : await lock.checkBio();
    busy = false;
    if (ok) onok(); else err = t('bio_failed');
  }
  async function submit() {
    if (busy || pin.length < 4) return;
    busy = true;
    const ok = verify === 'unlock' ? await lock.unlock(pin) : await lock.check(pin);
    busy = false;
    if (ok) { pin = ''; onok(); return; }
    pin = ''; shake = true; setTimeout(() => (shake = false), 400);
    err = lock.enabled ? t('pin_wrong', { n: Math.max(0, PIN_MAX_FAILS - lock.failures) }) : '';
  }
  function press(k: string) {
    err = '';
    if (k === 'del') pin = pin.slice(0, -1);
    else if (k === 'bio') void bio();
    else if (pin.length < 6) { pin += k; if (pin.length === 6) void submit(); }
  }
  function onkey(e: KeyboardEvent) {
    if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); else if (e.key === 'Enter') void submit();
  }
  onMount(() => { if (lock.bioEnabled) void bio(); });
</script>

<svelte:window onkeydown={onkey} />
<div class="pinpad">
  <h2>{title}</h2>
  <div class="dots-pin" class:shake aria-label={t('pin_enter')} role="status">
    {#each Array(6) as _, i (i)}<i class:on={i < pin.length} class:opt={i >= 4}></i>{/each}
  </div>
  <div class="err" role="alert">{err}</div>
  <div class="keys">
    {#each keys as k (k)}
      {#if k === 'bio'}
        {#if lock.bioEnabled}<button type="button" class="key icon" aria-label={t('bio_use')} onclick={() => press('bio')} disabled={busy}>
          <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 11v3m-4-5a4 4 0 0 1 8 0v5a8 8 0 0 1-1 4M5 12a7 7 0 0 1 14 0v2M9 13v2a6 6 0 0 0 1 3.5M2.5 9A10 10 0 0 1 21.5 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        {:else}<span></span>{/if}
      {:else}
        <button type="button" class="key" class:icon={k === 'del'} aria-label={k === 'del' ? t('pin_del') : k} onclick={() => press(k)} disabled={busy}>{#if k === 'del'}<Icon name="erase" size={24} />{:else}{k}{/if}</button>
      {/if}
    {/each}
  </div>
  <button class="btn primary block" type="button" disabled={busy || pin.length < 4} onclick={submit}>{t('confirm')}</button>
</div>
