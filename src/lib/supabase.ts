import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (see .env.example)');
/** Read BEFORE the client handles the URL: a password-reset link comes back as ?recovery=1&code=... */
const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
/** only a real reset link counts: ?recovery=1 WITH the one-time ?code= that Supabase exchanges (a bare ?recovery=1 is ignored) */
export const cameForRecovery = qs.get('recovery') === '1' && /^[\w-]{20,}$/.test(qs.get('code') ?? '');
/** Publishable key: safe in the browser. Data is protected by Row Level Security, never by hiding this key. */
export const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
