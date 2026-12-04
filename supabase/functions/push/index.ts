// Delivers Web Push notifications. Called by the database (push_notify) with a shared secret;
// the database decides who is told, this function only sends. Keys come from Vault (push_config).
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

type Cfg = { push_secret?: string; vapid_public?: string; vapid_private?: string };
type Sub = { endpoint: string; p256dh: string; auth: string; open_url: string | null };
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
let cfg: Cfg | null = null;

async function config(): Promise<Cfg> {
  if (cfg?.vapid_public && cfg.push_secret) return cfg;
  let { data, error } = await sb.rpc('push_config');
  if (error) throw error;
  cfg = data as Cfg;
  if (!cfg.vapid_public) {
    // first run: create the VAPID keys once and keep them in Vault
    const k = webpush.generateVAPIDKeys();
    const r = await sb.rpc('push_set_vapid', { p_public: k.publicKey, p_private: k.privateKey });
    if (r.error) throw r.error;
    ({ data, error } = await sb.rpc('push_config'));
    if (error) throw error;
    cfg = data as Cfg;
  }
  return cfg;
}

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });
  const c = await config();
  const body = await req.json().catch(() => null) as { init?: boolean; users?: string[]; links?: string[]; title?: string; body?: string; url?: string | null } | null;
  if (body?.init) return json({ ok: !!c.vapid_public });           // makes sure the keys exist; reveals nothing
  if (!c.push_secret || req.headers.get('x-push-secret') !== c.push_secret) return json({ error: 'forbidden' }, 403);
  if (!c.vapid_public || !c.vapid_private) return json({ error: 'no_keys' }, 500);
  webpush.setVapidDetails('https://kapital.biznimerik.com', c.vapid_public, c.vapid_private);

  const users = (body?.users ?? []).slice(0, 500), links = (body?.links ?? []).slice(0, 500);
  const subs: Sub[] = [];
  if (users.length) { const r = await sb.from('push_subs').select('endpoint,p256dh,auth,open_url').in('user_id', users); if (r.data) subs.push(...r.data); }
  if (links.length) { const r = await sb.from('push_subs').select('endpoint,p256dh,auth,open_url').in('link_id', links); if (r.data) subs.push(...r.data); }

  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    const payload = JSON.stringify({ title: body?.title ?? 'BN Kapital', body: body?.body ?? '', url: s.open_url ?? body?.url ?? '/' });
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high' }); sent++; }
    catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from('push_subs').delete().eq('endpoint', s.endpoint);   // phone unsubscribed
    }
  }));
  return json({ sent, of: subs.length });
});
