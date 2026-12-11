<script lang="ts">
  import { auth } from '../lib/state/auth.svelte';
  import { t, ui, errText } from '../lib/state/ui.svelte';
  import LangSwitch from '../lib/ui/LangSwitch.svelte';
  import Dialog from '../lib/ui/Dialog.svelte';
  // Google Play rule: an account that never created a business can also ask to be deleted, from inside the app
  let delOpen = $state(false), delReason = $state(''), delErr = $state(''), delBusy = $state(false), delOk = $state(false);
  async function sendDel(e: SubmitEvent) {
    e.preventDefault(); delErr = '';
    if (!ui.online) { delErr = t('del_offline'); return; }
    delBusy = true;
    try { await auth.requestDeletion(delReason); delOk = true; } catch (x) { delErr = errText(x); } finally { delBusy = false; }
  }
  // first Google sign-in: business name now, phone and location optional (they can be added later in Settings)
  // pre-filled with what was typed at sign-up (e-mail accounts), so a failed first attempt is just one tap to retry
  const md = (auth.session?.user.user_metadata ?? {}) as Record<string, string | undefined>;
  let name = $state(md.business_name ?? ''), phone = $state(md.phone ?? ''), address = $state(md.address ?? ''), busy = $state(false);
  let err = $state(auth.workspaceError ? errText(auth.workspaceError) : '');
  // invited by a business: join its team instead of creating a business
  let code = $state(''), joinErr = $state(auth.inviteError ? errText(auth.inviteError) : ''), joining = $state(false);
  async function join(e: SubmitEvent) {
    e.preventDefault(); joinErr = '';
    if (code.replace(/[^A-Za-z0-9]/g, '').length !== 8) { joinErr = t('e_invite_invalid'); return; }
    joining = true;
    try { await auth.joinTeam(code); } catch (x) { joinErr = errText(x); } finally { joining = false; }
  }
  // guided creation: first a clear choice, then one question per screen, then a summary before creating
  let mode = $state<'choose' | 'create' | 'join'>(auth.inviteError ? 'join' : md.business_name ? 'create' : 'choose');
  let step = $state(md.business_name ? 4 : 1);
  function nextStep() {
    err = '';
    if (step === 1 && name.trim().length < 2) { err = t('e_invalid_name'); return; }
    if (step === 2 && phone.trim() && !/^[\d\s+()-]{8,20}$/.test(phone.trim())) { err = t('bl_e_phone'); return; }
    step++;
  }
  function backStep() { err = ''; if (step > 1) step--; else mode = 'choose'; }
  async function submit(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (step < 4) { nextStep(); return; }
    if (name.trim().length < 2) { err = t('e_invalid_name'); return; }
    if (phone.trim() && !/^[\d\s+()-]{8,20}$/.test(phone.trim())) { err = t('bl_e_phone'); return; }
    busy = true;
    try { await auth.createWorkspace(name, phone, address); } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<div class="panel" style="min-height:100vh;align-items:center">
  <div class="onb">
  <div style="display:flex;justify-content:flex-end"><LangSwitch /></div>
  {#if mode === 'choose'}
  <div class="onb-head">
    <img src="/logo.png" alt="" width="64" height="64" />
    <h1>{t('onb_q')}</h1>
    <p class="muted">{t('onb_q_h')}</p>
  </div>
  <div class="onb-choices">
    <button type="button" class="card oc" onclick={() => { mode = 'create'; step = 1; err = ''; }}><span class="oc-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" /></svg></span><span><b>{t('onb_create_t')}</b><small>{t('onb_create_d')}</small></span><i class="oc-go" aria-hidden="true"></i></button>
    <button type="button" class="card oc" onclick={() => { mode = 'join'; }}><span class="oc-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5M17 8v6M14 11h6" /></svg></span><span><b>{t('onb_join_t')}</b><small>{t('onb_join_d')}</small></span><i class="oc-go" aria-hidden="true"></i></button>
  </div>
  <button class="btn block" type="button" style="margin-top:14px" onclick={() => auth.signOut()}>{t('signout')}</button>
  {:else if mode === 'join'}
  <form class="card join" onsubmit={join} novalidate>
    <b>{t('team_join_title')}</b>
    <p class="muted" style="margin:4px 0 0">{t('team_join_help')}</p>
    <label class="field"><span>{t('team_join_code')}</span><input bind:value={code} maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" /></label>
    <div class="err" role="alert">{joinErr}</div>
    <div class="bar"><button class="btn" type="button" onclick={() => (mode = 'choose')}>{t('back')}</button><button class="btn primary" disabled={joining}>{joining ? t('loading') : t('team_join_btn')}</button></div>
  </form>
  {:else}
  <form class="card onb-steps" onsubmit={submit} novalidate>
    <div class="onb-prog" aria-hidden="true">{#each [1, 2, 3, 4] as n (n)}<i class:on={n <= step}></i>{/each}</div>
    <small class="onb-count">{t('onb_step', { n: Math.min(step, 4), total: 4 })}</small>
    {#key step}
    <div class="onb-q">
      {#if step === 1}
        <h1>{t('onb_s1_t')}</h1><p class="muted">{t('onb_s1_h')}</p>
        <label class="field"><span>{t('business_name')}</span><input bind:value={name} maxlength="60" autocomplete="organization" placeholder={t('onb_s1_ph')} /></label>
      {:else if step === 2}
        <h1>{t('onb_s2_t')}</h1><p class="muted">{t('onb_s2_h')}</p>
        <label class="field"><span>{t('biz_phone_opt')}</span><input type="tel" inputmode="tel" bind:value={phone} maxlength="20" autocomplete="tel" placeholder="+509 …" /></label>
      {:else if step === 3}
        <h1>{t('onb_s3_t')}</h1><p class="muted">{t('onb_s3_h')}</p>
        <label class="field"><span>{t('biz_address')}</span><input bind:value={address} maxlength="160" autocomplete="address-level2" placeholder={t('onb_s3_ph')} /></label>
      {:else}
        <h1>{t('onb_review')}</h1>
        <dl class="onb-sum">
          <div><dt>{t('business_name')}</dt><dd>{name.trim() || '·'}</dd><button type="button" class="link" onclick={() => (step = 1)}>{t('onb_change')}</button></div>
          <div><dt>{t('biz_phone_opt')}</dt><dd>{phone.trim() || '·'}</dd><button type="button" class="link" onclick={() => (step = 2)}>{t('onb_change')}</button></div>
          <div><dt>{t('biz_address')}</dt><dd>{address.trim() || '·'}</dd><button type="button" class="link" onclick={() => (step = 3)}>{t('onb_change')}</button></div>
        </dl>
        <p class="onb-next muted">{t('onb_after')}</p>
      {/if}
    </div>
    {/key}
    <div class="err" role="alert">{err}</div>
    <div class="bar">
      <button class="btn" type="button" onclick={backStep}>{t('back')}</button>
      {#if step === 2 || step === 3}<button class="btn" type="button" onclick={() => { err = ''; if (step === 2) phone = ''; else address = ''; step++; }}>{t('onb_skip')}</button>{/if}
      <button class="btn primary" disabled={busy}>{busy ? t('loading') : step < 4 ? t('onb_next') : t('onb_create_btn')}</button>
    </div>
  </form>
  {/if}
  <p class="muted del-onb">{t('del_onb')} <button type="button" class="link" onclick={() => { delOpen = true; delReason = ''; delErr = ''; delOk = false; }}>{t('del_btn')}</button> · <a href="#/legal/delete">{t('del_more')}</a></p>
  </div>
</div>

<Dialog open={delOpen} title={t('del_title')} onclose={() => (delOpen = false)}>
  {#if delOk}
    <p>{t('del_sent')}</p>
    <div class="bar"><button class="btn primary" type="button" onclick={() => (delOpen = false)}>{t('close')}</button></div>
  {:else}
    <form onsubmit={sendDel} novalidate>
      <p>{t('del_warn_member')}</p>
      <label class="field"><span>{t('del_reason')}</span><textarea rows="3" maxlength="500" bind:value={delReason}></textarea></label>
      <div class="err" role="alert">{delErr}</div>
      <div class="bar"><button class="btn" type="button" onclick={() => (delOpen = false)}>{t('cancel')}</button><button class="btn danger armed" disabled={delBusy}>{delBusy ? t('loading') : t('del_confirm')}</button></div>
    </form>
  {/if}
</Dialog>

<style>
  .onb{width:100%;max-width:440px}
  .join{padding:18px;margin:14px 0 8px}
  .onb-head{text-align:center;margin:18px 0 18px}.onb-head img{border-radius:16px;box-shadow:var(--shadow-2)}
  .onb-head h1{font-size:26px;margin:14px 0 6px}.onb-head p{margin:0 auto;max-width:36ch;line-height:1.5}
  .onb-choices{display:grid;gap:10px}
  .oc{display:flex;align-items:center;gap:14px;width:100%;padding:16px;text-align:left;font:inherit;color:inherit;cursor:pointer;transition:transform .16s var(--ease-enter),box-shadow .2s,border-color .2s}
  .oc:active{transform:scale(.98)}@media(hover:hover){.oc:hover{box-shadow:var(--shadow-2);border-color:color-mix(in srgb,var(--btn) 35%,var(--line))}}
  .oc:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
  .oc span:not(.oc-ic){flex:1;display:flex;flex-direction:column;gap:3px}.oc b{font-size:16px}.oc small{font-size:13.5px;color:var(--mute);line-height:1.45}
  .oc-ic{flex:none;width:48px;height:48px;border-radius:var(--r);display:grid;place-items:center;background:var(--sage);color:var(--forest)}
  .oc-ic svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .oc-go{flex:none;width:9px;height:9px;border-right:2px solid var(--mute);border-bottom:2px solid var(--mute);transform:rotate(-45deg)}
  .onb-steps{padding:20px 18px 18px;margin-top:14px}
  .onb-prog{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.onb-prog i{height:5px;border-radius:5px;background:var(--line);transition:background-color .35s var(--ease-move)}.onb-prog i.on{background:var(--gold)}
  .onb-count{display:block;margin-top:10px;font-size:12px;font-weight:700;color:var(--mute)}
  .onb-q{animation:onb-in .35s var(--ease-enter) both}.onb-q h1{font-size:24px;margin:6px 0 6px}.onb-q>p{margin:0;line-height:1.55}
  @keyframes onb-in{from{opacity:0;transform:translateX(12px)}}
  .onb-sum{margin:14px 0 0;border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
  .onb-sum div{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:12px 14px;border-bottom:1px solid var(--line)}.onb-sum div:last-child{border:0}
  .onb-sum dt{font-size:12px;color:var(--mute);grid-column:1}.onb-sum dd{margin:0;font-weight:700;grid-column:1;overflow-wrap:anywhere}.onb-sum .link{grid-column:2;grid-row:1/3;align-self:center;padding:0;min-height:44px}
  .onb-next{margin:14px 0 0;line-height:1.55}
  .onb-steps .bar .btn:first-child{flex:none}
  @media(prefers-reduced-motion:reduce){.onb-q{animation:none}}
  .del-onb{margin:22px 0 8px;font-size:13px;text-align:center;line-height:1.6}
  .del-onb .link{padding:0;min-height:0;font-size:13px}
</style>
