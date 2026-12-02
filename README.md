# Biznis Nimerik Kapital — Svelte 5 + TypeScript + Vite + Supabase

PWA offline-first pou jesyon **Ti Kanè** ak **Sabotay**. Ebèjman: **Vercel**.

## Kòmanse
    npm install
    cp .env.example .env     # URL + kle piblik Supabase (pa janm mete service_role)
    npm run dev              # developman
    npm test                 # 37 tès (domèn, done/sync, konpozan)
    npm run build            # svelte-check + vite build -> dist/

## 1) Supabase (anvan tout bagay)
1. SQL Editor: kouri **an lòd** `supabase/migrations/20261130120000_init_schema.sql`, answit `20261201090000_sabotay_offline_ids.sql`.
2. Authentication > **URL Configuration**: *Site URL* = URL Vercel ou (egzanp `https://biznis-nimerik.vercel.app`);
   *Redirect URLs*: menm URL la + `http://localhost:5173`.
3. Authentication > Providers > **Email**: kite l aktif (dekoche "Confirm email" si ou vle teste pi vit).
4. Pou mete w admin platfòm: `insert into platform_admins(user_id) values ('<ID kont ou>');`

## 2) Koneksyon Google
1. console.cloud.google.com > APIs & Services > **OAuth consent screen** (External) > mete non app la, imèl ou.
2. Credentials > Create credentials > **OAuth client ID** > *Web application*.
   - **Authorized redirect URI**: `https://dkxtvsqtimzpyeyrjpsx.supabase.co/auth/v1/callback`
   - (Authorized JavaScript origins: URL Vercel ou.)
3. Kopye **Client ID** ak **Client secret**.
4. Supabase > Authentication > Providers > **Google** > aktive, kole Client ID + secret > Save.
Aplikasyon an itilize OAuth PKCE: Google retounen sou sit la ak `?code=...`, epi Supabase chanje l an sesyon.
Premye fwa yon kont Google antre, app la mande non biznis la (paj Onboarding).

## 3) Vercel
**Opsyon A (rekòmande): GitHub.** Mete pwojè a sou GitHub > vercel.com > *Add New Project* > chwazi repo a.
Vercel detekte Vite poukont li (`vercel.json` deja la). Nan *Environment Variables* ajoute:
    VITE_SUPABASE_URL                = https://dkxtvsqtimzpyeyrjpsx.supabase.co
    VITE_SUPABASE_PUBLISHABLE_KEY    = sb_publishable_...
Chak `git push` redeplwaye otomatikman.

**Opsyon B: dosye `dist` deja bati (san GitHub).**
    npm i -g vercel
    cd dist && vercel --prod
(`dist/vercel.json` gen header sekirite yo. Kle piblik la deja anndan bundle la.)

Header sekirite (CSP) otorize sèlman pwojè Supabase ou; `service_role` pa janm nan frontend.

## Achitekti
    src/lib/domain/   règ finansye pi (TypeScript): lajan an santim, dat lè Ayiti, Ti Kanè, Sabotay, ledger, plan
    src/lib/data/     Dexie (IndexedDB) + repo (ekri lokalman) + sync (outbox idanpotan -> Supabase RPC)
    src/lib/state/    auth (Google + imèl), sync, ui (Svelte 5 runes)
    src/lib/i18n/     Kreyòl / Franse / Anglè (TypeScript fòse menm kle nan 3 lang)
    src/lib/ui/       Splash, Dialog, Resi (imaj WhatsApp), CountUp
    src/views/        Login, Onboarding, Shell, Home, Moun, Ti Kanè, Sabotay, Kalandriye (lè Ayiti), Paramèt
    supabase/         schema SQL (RLS, ledger append-only, kota, resi sèvè, men Sabotay offline)

Prensip: menm règ nan kliyan ak sèvè · offline-first (outbox + `client_ref` idanpotan) ·
tranzaksyon pa janm efase (ranvèsman) · Free = an liy sèlman, Basic/Plus = offline.

## Pwochen etap
PIN · paj patisipan (RPC `participant_portal`) · peman abònman · rapò PDF/Excel · modifye regleman.
