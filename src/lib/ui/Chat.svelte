<script lang="ts" module>
  export interface ChatItem { id: string; mine: boolean; name: string; body: string; at: string; system?: boolean }
</script>

<script lang="ts">
  import { tick } from 'svelte';
  let { items, onsend, canSend = true, locked = '', placeholder, sendLabel, emptyLabel, loc = 'fr-HT', max = 2000 }: {
    items: ChatItem[]; onsend: (body: string) => Promise<void>; canSend?: boolean; locked?: string;
    placeholder: string; sendLabel: string; emptyLabel: string; loc?: string; max?: number;
  } = $props();
  let text = $state(''), busy = $state(false), err = $state(''), box = $state<HTMLElement>();
  const time = (iso: string) => new Date(iso).toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  // newest at the bottom, kept in view when messages arrive
  $effect(() => { void items.length; void tick().then(() => box?.scrollTo({ top: box.scrollHeight })); });
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const b = text.trim(); if (!b || busy) return;
    busy = true; err = '';
    try { await onsend(b); text = ''; } catch (x) { err = String((x as Error).message ?? x); } finally { busy = false; }
  }
  function keys(e: KeyboardEvent) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); (e.currentTarget as HTMLTextAreaElement).form?.requestSubmit(); } }
</script>

<div class="chat">
  <div class="msgs" bind:this={box} role="log" aria-live="polite">
    {#each items as m (m.id)}
      <div class="b" class:me={m.mine} class:sys={m.system}>
        {#if !m.mine}<small class="who">{m.name}</small>{/if}
        <p>{m.body}</p>
        <small class="at">{time(m.at)}</small>
      </div>
    {:else}<p class="muted none">{emptyLabel}</p>{/each}
  </div>
  {#if canSend}
    <form class="compose" onsubmit={submit}>
      <textarea bind:value={text} rows="1" maxlength={max} {placeholder} aria-label={placeholder} onkeydown={keys}></textarea>
      <button class="btn primary" disabled={busy || !text.trim()} aria-label={sendLabel}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12l16-8-6 16-2.5-6.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
      </button>
    </form>
    {#if err}<div class="err" role="alert">{err}</div>{/if}
  {:else if locked}<p class="muted lock">{locked}</p>{/if}
</div>

<style>
  .chat{display:flex;flex-direction:column;gap:10px;min-height:0}
  .msgs{display:flex;flex-direction:column;gap:8px;max-height:min(60vh,560px);overflow-y:auto;padding:4px 2px;overscroll-behavior:contain}
  .b{max-width:82%;align-self:flex-start;padding:9px 12px;border-radius:16px 16px 16px 4px;background:var(--card, #fff);border:1px solid var(--line);
     animation:pop .22s cubic-bezier(0.22, 1, 0.36, 1) both}
  .b.me{align-self:flex-end;border-radius:16px 16px 4px 16px;background:var(--accent-soft, rgba(16,120,80,.12));border-color:transparent}
  .b.sys{border-style:dashed}
  .b p{margin:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}
  .who{font-weight:700;display:block}
  .at{opacity:.6;font-size:.72rem}
  .none{text-align:center;padding:24px 0}
  .compose{display:flex;gap:8px;align-items:flex-end}
  .compose textarea{flex:1;resize:none;min-height:44px;max-height:140px;field-sizing:content}
  .compose .btn{min-width:48px}
  .lock{text-align:center;font-size:.9rem}
  @keyframes pop{from{opacity:0;transform:translateY(6px) scale(.98)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion: reduce){.b{animation:none}}
</style>
