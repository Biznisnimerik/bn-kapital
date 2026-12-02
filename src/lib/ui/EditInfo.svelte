<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, ui, errText } from '../state/ui.svelte';
  import { ctx } from '../state/ctx';
  import { supabase } from '../supabase';
  import { updateGroupInfo, updateSessionInfo } from '../data/repo';
  import { formatDate, isValidDate } from '../domain/dates';
  import type { SabotayGroup, TikaneSession } from '../domain/types';

  /** Edit what may change after creation: name, rules, end date (and withdrawal date). Money terms stay frozen. */
  let { open, kind, item, onclose }: { open: boolean; kind: 'tk' | 'sb'; item: TikaneSession | SabotayGroup; onclose: () => void } = $props();
  let f = $state({ name: '', rules: '', end: '', wdd: '' }), err = $state(''), busy = $state(false);
  let history = $state<{ old_rules: string | null; old_end_date: string | null; changed_at: string }[]>([]);
  const wdDate = $derived(kind === 'tk' && (item as TikaneSession).withdrawal_policy === 'date');

  $effect(() => {
    if (!open) return;
    f = { name: item.name, rules: item.rules ?? '', end: item.end_date ?? '', wdd: (item as TikaneSession).withdrawal_date ?? '' };
    err = ''; history = [];
    if (ui.online) void supabase.from('rule_history').select('old_rules, old_end_date, changed_at').eq('ref_id', item.id).order('changed_at', { ascending: false }).limit(10)
      .then(({ data }) => { history = (data ?? []) as typeof history; }, () => {});
  });

  async function save(e: SubmitEvent) {
    e.preventDefault(); err = '';
    if (f.name.trim().length < 2) { err = t('e_invalid_name'); return; }
    if ((f.end && (!isValidDate(f.end) || f.end < item.start_date)) || (wdDate && !isValidDate(f.wdd))) { err = t('e_date'); return; }
    busy = true;
    try {
      const edit = { name: f.name, rules: f.rules, end_date: f.end || null, withdrawal_date: wdDate ? f.wdd : null };
      if (kind === 'tk') await updateSessionInfo(ctx(), item.id, edit); else await updateGroupInfo(ctx(), item.id, edit);
      ui.say(t('saved')); onclose();
    } catch (x) { err = errText(x); } finally { busy = false; }
  }
</script>

<Dialog {open} title={t('edit_title')} {onclose}>
  <form onsubmit={save} novalidate>
    <p class="muted" style="margin:0">{t('edit_help')}</p>
    <label class="field"><span>{t('tk_name')}</span><input bind:value={f.name} maxlength="60" /></label>
    <div class="row2">
      <label class="field"><span>{t('tk_end')}</span><input type="date" bind:value={f.end} min={item.start_date} /></label>
      {#if wdDate}<label class="field"><span>{t('wd_date_label')}</span><input type="date" bind:value={f.wdd} /></label>{/if}
    </div>
    <label class="field"><span>{t('tk_rules')}</span><textarea bind:value={f.rules} maxlength="2000"></textarea></label>
    <div class="err" role="alert">{err}</div>
    <div class="bar"><button class="btn" type="button" onclick={onclose}>{t('cancel')}</button><button class="btn primary" disabled={busy}>{t('save')}</button></div>
    {#if history.length}
      <details class="hist"><summary>{t('rule_history')} ({history.length})</summary>
        {#each history as h, i (i)}
          <div class="hrow"><b>{formatDate(h.changed_at.slice(0, 10))}</b>{#if h.old_end_date}<span class="muted"> · {t('tk_end').split(' (')[0]}: {formatDate(h.old_end_date)}</span>{/if}
            <p class="muted">{h.old_rules || '—'}</p></div>
        {/each}
      </details>
    {/if}
  </form>
</Dialog>
