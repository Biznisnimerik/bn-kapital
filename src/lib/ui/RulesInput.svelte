<script lang="ts">
  import { continueList } from './rules';
  /** Rules editor that numbers itself: starts with "1. ", Enter adds the next number, Enter on an empty item stops. */
  let { value = $bindable(), label, max = 2000 }: { value: string; label: string; max?: number } = $props();
  let el = $state<HTMLTextAreaElement>();
  function focus() { if (!value.trim()) { value = '1. '; queueMicrotask(() => el?.setSelectionRange(3, 3)); } }
  function blur() { if (/^\s*1\.\s*$/.test(value)) value = ''; }
  function key(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.shiftKey || !el || el.selectionStart !== el.selectionEnd) return;
    const r = continueList(value, el.selectionStart);
    if (!r || r.text.length > max) return;
    e.preventDefault();
    value = r.text;
    queueMicrotask(() => el?.setSelectionRange(r.caret, r.caret));
  }
</script>

<label class="field"><span>{label}</span>
  <textarea bind:this={el} bind:value maxlength={max} onfocus={focus} onblur={blur} onkeydown={key} rows="4"></textarea>
</label>
