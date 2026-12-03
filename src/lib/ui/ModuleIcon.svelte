<script lang="ts">
  import type { ModuleCode } from '../domain/types';
  /** One icon per module, same stroke family as the navigation (24px grid, round caps). */
  const P: Record<ModuleCode, string> = {
    tikane: 'M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15 9.5a6 6 0 1 1-5.5 5.5',
    sabotay: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13 20c0-3 2.5-5 5.5-5s3 2 3 5',
    solidarite: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10zM8.5 11.5h2l1-2 1.5 4 1-2h1.5',
    kredi: 'M3 7h18v10H3zM3 10.5h18M7 14h3M15 7V5M9 7V5',
    epay: 'M5 9h14l-1 11H6zM9 9V7a3 3 0 0 1 6 0v2M10 14h4',
    ekonomi: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 13.5a.5.5 0 1 0 0-1M19 3l-4.5 4.5M16 3h3v3'
  };
  let { code, size = 22 }: { code: ModuleCode; size?: number } = $props();
</script>

<svg class="micon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={P[code]} /></svg>

<style>
  .micon{stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none}
</style>
