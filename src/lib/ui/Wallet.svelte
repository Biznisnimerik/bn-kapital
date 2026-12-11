<script lang="ts">
  /*
   Login illustration: the "bous nimerik", a navy leather wallet built in real CSS 3D (layered panels with
   thickness, a gold BN card and a sky-blue card, a strap with a gold snap) and three spinning gourde coins.
   Motion: it turns in once, then floats; the gold card peeks out now and then; on a mouse it follows the
   pointer a little. Everything stands still under prefers-reduced-motion.
  */
  let el: HTMLDivElement | undefined = $state();
  $effect(() => {
    const host = el?.closest('.hero') as HTMLElement | null;
    if (!el || !host || !matchMedia('(pointer:fine)').matches || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const box = el;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = box.getBoundingClientRect();
        const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)));
        const y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)));
        box.style.setProperty('--px', x.toFixed(3));
        box.style.setProperty('--py', y.toFixed(3));
      });
    };
    const leave = () => { box.style.setProperty('--px', '0'); box.style.setProperty('--py', '0'); };
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(raf); host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', leave); };
  });
  const SLICES = [1, 2, 3, 4, 5, 6];
  const COINS = [
    { x: -6, y: 34, d: '0s', s: 1 },
    { x: 272, y: 8, d: '-2.2s', s: 0.82 },
    { x: 250, y: 214, d: '-4.1s', s: 0.68 },
  ];
</script>

<div class="w3" bind:this={el} aria-hidden="true">
  <div class="w3-stage">
    <div class="w3-shadow"></div>
    <div class="w3-in">
      <div class="w3-float">
        <div class="w3-obj">
          <div class="w3-back"></div>
          <div class="w3-card c2"><i class="c2-band"></i><b>BN</b></div>
          <div class="w3-card c1">
            <i class="chip"></i>
            <svg class="nfc" viewBox="0 0 24 24" width="18" height="18"><path d="M8 7a7 7 0 0 1 0 10M12 4.5a11 11 0 0 1 0 15M4.5 9.5a3.5 3.5 0 0 1 0 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
            <b>BN</b>
            <span class="num">•••• 2026</span>
            <i class="gloss"></i>
          </div>
          {#each SLICES as z (z)}<div class="w3-front slice" style:--z="{z}px"></div>{/each}
          <div class="w3-front face"><span class="emb">BIZNIS NIMERIK</span></div>
          {#each SLICES.slice(0, 4) as z (z)}<div class="w3-strap slice" style:--z="{8 + z}px"></div>{/each}
          <div class="w3-strap face"><i class="snap"></i></div>
        </div>
        {#each COINS as c, n (n)}
          <div class="coin" style:left="{c.x}px" style:top="{c.y}px" style:--d={c.d} style:--s={c.s}>
            <div class="coin-spin">
              {#each [-3, -2, -1, 0, 1, 2, 3] as z (z)}<i class="edge" style:--z="{z}px"></i>{/each}
              <i class="cf front">G</i><i class="cf back">G</i>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .w3{--sc:.78;--px:0;--py:0;width:calc(340px * var(--sc));height:calc(280px * var(--sc));flex:none;pointer-events:none}
  .w3-stage{position:relative;width:340px;height:280px;transform:scale(var(--sc));transform-origin:0 0;perspective:900px;perspective-origin:50% 40%}
  .w3-in,.w3-float,.w3-obj,.coin,.coin-spin{transform-style:preserve-3d}
  .w3-in{position:absolute;inset:0;animation:w3-in 1.3s cubic-bezier(.16,1,.3,1) .2s both}
  .w3-float{position:absolute;inset:0;animation:w3-float 7s ease-in-out 1.5s infinite}
  .w3-obj{position:absolute;left:30px;top:40px;width:280px;height:200px;
    transform:rotateX(calc(14deg - var(--py) * 9deg)) rotateY(calc(-22deg + var(--px) * 16deg));transition:transform .6s cubic-bezier(.2,.8,.2,1)}
  .w3-shadow{position:absolute;left:50px;right:40px;bottom:6px;height:34px;border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.55),transparent);filter:blur(4px);animation:w3-shadow 7s ease-in-out 1.5s infinite}

  .w3-obj > *{position:absolute;backface-visibility:hidden}
  .w3-back{left:0;top:34px;width:280px;height:166px;border-radius:22px;transform:translateZ(-14px);
    background:linear-gradient(180deg,#0f2c57,#061630);box-shadow:inset 0 1px 0 rgba(255,255,255,.1)}

  .w3-card{width:214px;height:134px;border-radius:14px;overflow:hidden}
  .c2{left:46px;top:4px;transform:translateZ(-9px) rotate(7deg);background:linear-gradient(135deg,#9fd0f5,#4a9ad8 55%,#2e78bd);box-shadow:0 6px 14px rgba(0,0,0,.3)}
  .c2-band{position:absolute;left:0;right:0;top:30px;height:16px;background:linear-gradient(90deg,#d21034,#b30d2c)}
  .c2 b{position:absolute;right:14px;bottom:12px;font:800 20px/1 "Plus Jakarta Sans",system-ui,sans-serif;color:#fff;letter-spacing:-.04em}
  .c1{left:26px;top:14px;transform:translateZ(-4px) rotate(-3deg);background:linear-gradient(135deg,#fbe7a1,#f2c94c 40%,#c99a22 80%,#a77c12);
    box-shadow:0 8px 18px rgba(0,0,0,.35),inset 0 0 0 1px rgba(255,255,255,.45);color:#0b2347;animation:w3-peek 9s cubic-bezier(.45,0,.2,1) 3s infinite}
  .chip{position:absolute;left:18px;top:30px;width:34px;height:26px;border-radius:6px;background:linear-gradient(135deg,#fff3c8,#d8b25a 50%,#9c7526);box-shadow:inset 0 0 0 1px rgba(124,92,34,.5)}
  .chip::before,.chip::after{content:"";position:absolute;background:rgba(124,92,34,.45)}
  .chip::before{left:0;right:0;top:12px;height:1px}.chip::after{top:0;bottom:0;left:16px;width:1px}
  .nfc{position:absolute;left:60px;top:34px;color:rgba(11,35,71,.55)}
  .c1 b{position:absolute;right:16px;top:14px;font:800 26px/1 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:-.05em}
  .num{position:absolute;left:18px;bottom:14px;font:700 12px/1 ui-monospace,monospace;letter-spacing:.14em;opacity:.7}
  .gloss{position:absolute;top:-40%;left:-60%;width:40%;height:180%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);transform:rotate(20deg);animation:w3-gloss 6s ease-in-out 2s infinite}

  .w3-front{left:0;top:84px;width:280px;height:116px;border-radius:16px 16px 22px 22px}
  .w3-front.slice{transform:translateZ(var(--z));background:#040e20}
  .w3-front.face{transform:translateZ(7px);background:linear-gradient(170deg,#2a62ad 0%,#16407c 30%,#0b2347 78%,#071a36);
    box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -14px 24px rgba(0,0,0,.28)}
  .w3-front.face::before{content:"";position:absolute;inset:9px;border-radius:11px 11px 16px 16px;border:1.4px dashed rgba(242,201,76,.6)}
  .emb{position:absolute;left:22px;bottom:20px;font:700 11px/1 var(--serif,Georgia,serif);letter-spacing:.3em;color:rgba(255,255,255,.16);text-shadow:0 -1px 0 rgba(0,0,0,.35)}

  .w3-strap{left:190px;top:112px;width:104px;height:54px;border-radius:0 27px 27px 0}
  .w3-strap.slice{transform:translateZ(var(--z));background:#040e20}
  .w3-strap.face{transform:translateZ(13px);background:linear-gradient(180deg,#1d4f91,#0b2347);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),-6px 4px 12px rgba(0,0,0,.25)}
  .w3-strap.face::before{content:"";position:absolute;inset:6px 8px 6px 0;border-radius:0 21px 21px 0;border:1.2px dashed rgba(242,201,76,.55);border-left:0}
  .snap{position:absolute;right:14px;top:15px;width:24px;height:24px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff4cf,#f2c94c 40%,#9c7526);box-shadow:0 2px 4px rgba(0,0,0,.4),inset 0 0 0 4px rgba(124,92,34,.25)}

  .coin{position:absolute;width:44px;height:44px;transform:translateZ(40px) scale(var(--s));animation:w3-bob 5s ease-in-out var(--d) infinite}
  .coin-spin{position:absolute;inset:0;animation:w3-spin 6s linear var(--d) infinite}
  .coin i{position:absolute;inset:0;border-radius:50%}
  .edge{transform:translateZ(var(--z));background:#a77c12}
  .cf{display:grid;place-items:center;font:800 20px/1 "Plus Jakarta Sans",system-ui,sans-serif;font-style:normal;color:#8a6510;
    background:radial-gradient(circle at 35% 30%,#fff1bf,#f2c94c 45%,#c99a22 85%);box-shadow:inset 0 0 0 3px rgba(167,124,18,.55);backface-visibility:hidden}
  .cf.front{transform:translateZ(3.5px)}.cf.back{transform:rotateY(180deg) translateZ(3.5px)}

  @keyframes w3-in{from{opacity:0;transform:translateY(36px) rotateY(-55deg) rotateX(18deg)}}
  @keyframes w3-float{50%{transform:translateY(-10px) rotateZ(-1.2deg)}}
  @keyframes w3-shadow{50%{transform:scaleX(.9);opacity:.7}}
  @keyframes w3-peek{0%,62%,100%{translate:0 0}72%,88%{translate:0 -26px}}
  @keyframes w3-gloss{0%,60%{left:-60%}100%{left:140%}}
  @keyframes w3-bob{50%{translate:0 -12px}}
  @keyframes w3-spin{to{transform:rotateY(360deg)}}
  @media(prefers-reduced-motion:reduce){.w3 *{animation:none!important;transition:none!important}}
</style>
