<script lang="ts">
  /*
   Login illustration: a green leather wallet with a gold BN card, drawn to look like a real object
   (leather grain + relief lighting, soft cast shadow, embossed stitching, metallic chip). Motion is discreet:
   the card rises once, the wallet breathes; nothing moves under prefers-reduced-motion.
  */
</script>

<svg class="wallet-art" viewBox="0 0 400 360" role="img" aria-label="BN Kapital">
  <defs>
    <!-- leather grain: a small tiled texture (cheap on low-end phones, unlike SVG turbulence/lighting filters) -->
    <pattern id="wl-grain" width="48" height="48" patternUnits="userSpaceOnUse"><image href="data:image/png;base64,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" width="48" height="48" /></pattern>
    <filter id="wl-soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="9" /></filter>
    <filter id="wl-card" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#000" flood-opacity=".35" /></filter>
    <linearGradient id="wl-body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1b6b43" /><stop offset=".18" stop-color="#145a37" /><stop offset=".75" stop-color="#0c3f26" /><stop offset="1" stop-color="#082d1b" />
    </linearGradient>
    <linearGradient id="wl-side" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#000" stop-opacity=".28" /><stop offset=".12" stop-color="#000" stop-opacity="0" /><stop offset=".88" stop-color="#000" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity=".32" />
    </linearGradient>
    <linearGradient id="wl-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d4429" /><stop offset="1" stop-color="#05200f" /></linearGradient>
    <linearGradient id="wl-strap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17603c" /><stop offset="1" stop-color="#0a3520" /></linearGradient>
    <linearGradient id="wl-cardfill" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ecd28c" /><stop offset=".5" stop-color="#d1a84e" /><stop offset="1" stop-color="#a47b2c" />
    </linearGradient>
    <linearGradient id="wl-gloss" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset=".5" stop-color="#fff" stop-opacity=".32" /><stop offset="1" stop-color="#fff" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="wl-chip" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1e2b0" /><stop offset=".5" stop-color="#c9a35a" /><stop offset="1" stop-color="#8d6a2a" /></linearGradient>
    <radialGradient id="wl-snap" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff4cf" /><stop offset=".4" stop-color="#d4ac55" /><stop offset="1" stop-color="#7b5a1c" /></radialGradient>
    <clipPath id="wl-cardclip"><rect x="104" y="64" width="196" height="124" rx="12" /></clipPath>
    <clipPath id="wl-bodyclip"><path d="M58 186q0-22 22-22h240q22 0 22 22v112q0 24-24 24H82q-24 0-24-24z" /></clipPath>
  </defs>

  <!-- soft cast shadow on the table -->
  <ellipse class="w-shadow" cx="200" cy="330" rx="150" ry="16" fill="#000" opacity=".45" filter="url(#wl-soft)" />

  <g class="w-float">
    <!-- back leather (inside of the wallet) -->
    <path d="M62 170q0-24 24-24h228q24 0 24 24v40H62z" fill="url(#wl-back)" /><path class="grain" d="M62 170q0-24 24-24h228q24 0 24 24v40H62z" fill="url(#wl-grain)" />
    <!-- cards -->
    <g class="w-card2" filter="url(#wl-card)"><rect x="124" y="74" width="190" height="118" rx="12" fill="#cfe3cf" transform="rotate(5 219 133)" />
      <rect x="124" y="98" width="190" height="16" fill="#1b3c31" opacity=".22" transform="rotate(5 219 133)" /></g>
    <g class="w-card" filter="url(#wl-card)">
      <rect x="104" y="64" width="196" height="124" rx="12" fill="url(#wl-cardfill)" />
      <g clip-path="url(#wl-cardclip)">
        <rect class="w-gloss" x="40" y="40" width="80" height="190" fill="url(#wl-gloss)" transform="rotate(20 80 135)" />
        <path d="M104 150q90-40 196-12v50H104z" fill="#000" opacity=".06" />
      </g>
      <rect x="122" y="90" width="32" height="25" rx="5" fill="url(#wl-chip)" />
      <path d="M122 102.5h32M138 90v25M130 90v8M146 107v8" stroke="#7c5c22" stroke-width=".9" opacity=".55" />
      <text x="282" y="106" text-anchor="end" font-size="24" font-weight="800" fill="#2a3b2f" fill-opacity=".85" font-family="Georgia,serif" letter-spacing="-.5">BN</text>
      <rect x="104.5" y="64.5" width="195" height="123" rx="11.5" fill="none" stroke="#fff" stroke-opacity=".35" />
    </g>
    <!-- front pocket -->
    <path d="M58 186q0-22 22-22h240q22 0 22 22v112q0 24-24 24H82q-24 0-24-24z" fill="url(#wl-body)" /><path class="grain" d="M58 186q0-22 22-22h240q22 0 22 22v112q0 24-24 24H82q-24 0-24-24z" fill="url(#wl-grain)" />
    <g clip-path="url(#wl-bodyclip)">
      <rect x="58" y="164" width="284" height="158" fill="url(#wl-side)" />
      <path d="M58 186q0-22 22-22h240q22 0 22 22v6H58z" fill="#fff" opacity=".09" />
      <ellipse cx="200" cy="335" rx="190" ry="40" fill="#000" opacity=".22" />
    </g>
    <!-- embossed stitching: a dark groove with a lit thread under it -->
    <path d="M72 192q0-14 14-14h228q14 0 14 14v100q0 16-16 16H88q-16 0-16-16z" fill="none" stroke="#04170c" stroke-opacity=".55" stroke-width="2.2" stroke-dasharray="6 5" />
    <path d="M72 192q0-14 14-14h228q14 0 14 14v100q0 16-16 16H88q-16 0-16-16z" fill="none" stroke="#e9d9a8" stroke-opacity=".55" stroke-width="1.1" stroke-dasharray="6 5" transform="translate(0 .8)" />
    <text x="94" y="296" font-size="12.5" font-weight="700" fill="#000" fill-opacity=".28" font-family="Georgia,serif" letter-spacing="3">BIZNIS NIMERIK</text>
    <text x="94" y="295" font-size="12.5" font-weight="700" fill="#fff" fill-opacity=".1" font-family="Georgia,serif" letter-spacing="3">BIZNIS NIMERIK</text>
    <!-- strap with metal snap -->
    <path d="M256 214h70q20 0 20 20v20q0 20-20 20h-70z" fill="url(#wl-strap)" /><path class="grain" d="M256 214h70q20 0 20 20v20q0 20-20 20h-70z" fill="url(#wl-grain)" />
    <path d="M256 214h70q20 0 20 20" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="1.5" />
    <path d="M262 221h62q14 0 14 14v18q0 14-14 14h-62" fill="none" stroke="#e9d9a8" stroke-opacity=".45" stroke-width="1" stroke-dasharray="5 4" />
    <circle cx="317" cy="246" r="11" fill="#000" opacity=".35" />
    <circle cx="316" cy="244" r="10.5" fill="url(#wl-snap)" />
    <circle cx="316" cy="244" r="6" fill="none" stroke="#7b5a1c" stroke-opacity=".6" />
  </g>
</svg>
