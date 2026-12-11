<script lang="ts">
  /** Glass jar that fills up to `pct` (0-100): the client sees their Ti Kanè / goal / loan move forward. */
  let { pct, label = '', sub = '', tone = 'gold' }: { pct: number; label?: string; sub?: string; tone?: 'gold' | 'ok' | 'blue' } = $props();
  const target = $derived(Math.max(0, Math.min(100, Math.round(pct || 0))));
  let shown = $state(0);
  $effect(() => { const p = target; const id = requestAnimationFrame(() => (shown = p)); return () => cancelAnimationFrame(id); });
</script>

<div class="j3" data-tone={tone} class:full={target >= 100} style:--p={shown} role="img" aria-label={`${target}%`}>
  <div class="scene">
    <div class="jar">
      <div class="liq"><i class="surf"></i><b class="c c1"></b><b class="c c2"></b><b class="c c3"></b></div>
      <i class="glass"></i><i class="shine"></i>
      <span class="pct">{target}%</span>
    </div>
    <i class="lid"></i><i class="floor"></i>
  </div>
  {#if label}<div class="txt"><b>{label}</b>{#if sub}<small>{sub}</small>{/if}</div>{/if}
</div>

<style>
  .j3{--a:#ffe08a;--b:#f2c94c;--d:#b8860b;display:flex;align-items:center;gap:16px}
  .j3[data-tone='ok']{--a:#9ff0c0;--b:#2fbf71;--d:#16794a}
  .j3[data-tone='blue']{--a:#a9d4ff;--b:#3d8bfd;--d:#0b2347}
  .scene{position:relative;width:92px;height:128px;flex:none;perspective:420px}
  .jar{position:absolute;inset:14px 6px 8px;border-radius:20px 20px 26px 26px/14px 14px 22px 22px;overflow:hidden;transform:rotateX(7deg);
    background:linear-gradient(90deg,rgba(255,255,255,.22),rgba(255,255,255,.04) 30%,rgba(255,255,255,0) 60%,rgba(255,255,255,.14));
    box-shadow:inset 0 0 0 2px rgba(255,255,255,.35),inset -8px 0 14px rgba(0,0,0,.18),0 10px 22px rgba(11,35,71,.28)}
  .liq{position:absolute;left:0;right:0;bottom:0;height:calc(var(--p) * 1%);transition:height 1.6s cubic-bezier(.22,1,.36,1);
    background:linear-gradient(90deg,var(--d),var(--b) 35%,var(--a) 55%,var(--b) 75%,var(--d))}
  .surf{position:absolute;left:-2px;right:-2px;top:-7px;height:14px;border-radius:50%;background:radial-gradient(ellipse at 50% 40%,#fff8 0,var(--a) 45%,var(--b) 100%);animation:wob 3.2s ease-in-out infinite}
  .full .surf{top:-2px}
  .c{position:absolute;bottom:4px;width:13px;height:5px;border-radius:50%;background:radial-gradient(ellipse at 40% 30%,#fffbe6,var(--b) 60%,var(--d));box-shadow:0 1px 0 var(--d);animation:rise 3.6s ease-in infinite;opacity:0}
  .c1{left:22%}.c2{left:52%;animation-delay:1.2s}.c3{left:36%;animation-delay:2.4s}
  .glass{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 0,rgba(255,255,255,.45),transparent 22%),radial-gradient(ellipse at 50% 100%,rgba(0,0,0,.18),transparent 26%);pointer-events:none}
  .shine{position:absolute;top:10%;bottom:12%;left:14%;width:10px;border-radius:8px;background:linear-gradient(180deg,rgba(255,255,255,.75),rgba(255,255,255,.08));filter:blur(.4px);animation:glint 5s ease-in-out infinite}
  .pct{position:absolute;inset:0;display:grid;place-items:center;font-weight:800;font-size:19px;color:#fff;text-shadow:0 1px 3px rgba(11,35,71,.9),0 0 1px #0b2347}
  .lid{position:absolute;left:4px;right:4px;top:2px;height:20px;border-radius:50%/50%;background:linear-gradient(90deg,#7a5a00,#f2c94c 35%,#fff3c4 50%,#d4a017 70%,#7a5a00);box-shadow:0 3px 0 #6b4e00,0 6px 10px rgba(0,0,0,.25)}
  .floor{position:absolute;left:8px;right:8px;bottom:0;height:12px;border-radius:50%;background:radial-gradient(ellipse,rgba(11,35,71,.35),transparent 70%)}
  .txt{display:flex;flex-direction:column;gap:2px;min-width:0}.txt b{font-size:22px;line-height:1.15}.txt small{color:var(--mute,#64748b)}
  @keyframes wob{0%,100%{transform:translateY(0) scaleX(1)}50%{transform:translateY(2px) scaleX(.97)}}
  @keyframes rise{0%{transform:translateY(0) rotate(0);opacity:0}15%{opacity:1}80%{opacity:.9}100%{transform:translateY(-70px) rotate(25deg);opacity:0}}
  @keyframes glint{0%,100%{opacity:.55}50%{opacity:1}}
  @media (prefers-reduced-motion:reduce){.liq{transition:none}.surf,.c,.shine{animation:none}.c{display:none}}
</style>
