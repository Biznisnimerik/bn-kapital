import { supabase } from '../supabase';

/** App-wide settings written by the platform admin (public, read by every visitor). Cached so the app also shows them offline. */
export interface AppSettings {
  announcement: string; announcement_level: 'info' | 'warn'; trial_days: number; signups_open: boolean;
  support_phone: string; support_whatsapp: string; support_email: string; updated_at?: string;
  /** BRH reference rate (HTG for 1 USD) entered by the admin, and its date: used for Binance / Meru prices */ usd_rate?: number | null; usd_rate_date?: string | null;
  /** platform social network links (https), set by the admin, shown at the bottom of Settings */ social_links?: Partial<Record<string, string>>;
}
const DEFAULTS: AppSettings = { announcement: '', announcement_level: 'info', trial_days: 15, signups_open: true, support_phone: '', support_whatsapp: '', support_email: 'biznimerik@gmail.com' };
const KEY = 'bnk-settings';
const cached = (): AppSettings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; } };

class Settings {
  value = $state.raw<AppSettings>(cached());
  async load() {
    try {
      const { data, error } = await supabase.from('app_settings').select('*').maybeSingle();
      if (error || !data) return;                                  // database without the admin-console migration: keep defaults
      this.value = { ...DEFAULTS, ...(data as Partial<AppSettings>) };
      try { localStorage.setItem(KEY, JSON.stringify(this.value)); } catch { /* storage unavailable */ }
    } catch { /* offline */ }
  }
  /** wa.me link for the support WhatsApp number ('' when none) */
  /** numeric rate, or null when the admin has not set one (dollar methods are then hidden) */
  get usdRate(): number | null { const r = Number(this.value.usd_rate); return r >= 50 ? r : null; }
  get whatsappLink() { const d = this.value.support_whatsapp.replace(/\D/g, ''); return d.length >= 8 ? `https://wa.me/${d}` : ''; }
}
export const appSettings = new Settings();
