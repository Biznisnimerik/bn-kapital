<script lang="ts">
  import PinPad from './PinPad.svelte';
  import { t } from '../state/ui.svelte';
  import { auth } from '../state/auth.svelte';
  import { lock } from '../state/lock.svelte';
  async function forgot() { lock.clear(); await auth.signOut(); }
</script>

<div class="lockscreen" role="dialog" aria-modal="true" aria-label={t('pin_locked')}>
  <div class="lock-card">
    <img src="/logo.png" alt="" width="56" height="56" />
    <b>{auth.workspace?.business_name ?? 'Biznis Nimerik Kapital'}</b>
    <PinPad verify="unlock" title={lock.bioEnabled ? t('pin_or_bio') : t('pin_enter')} onok={() => {}} />
    <button class="link" type="button" onclick={forgot}>{t('pin_forgot')}</button>
  </div>
</div>
