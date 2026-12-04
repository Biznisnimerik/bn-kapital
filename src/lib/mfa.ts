import { supabase } from './supabase';

/** Two-step verification (TOTP: Google Authenticator, Microsoft Authenticator, 2FAS...).
 *  The server refuses a business or the admin panel to a password-only session once it is on (see mfa_ok()). */
export interface Factor { id: string; name: string; created_at: string }

export async function factors(): Promise<Factor[]> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return (data?.totp ?? []).filter((f) => f.status === 'verified').map((f) => ({ id: f.id, name: f.friendly_name ?? '', created_at: f.created_at }));
}

/** the session still has to type the code (password-only session of an account with two-step on) */
export async function needsCode(): Promise<boolean> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return false;
  return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

/** step 1 of turning it on: a QR code to scan (and the secret, for typing by hand) */
export async function startEnroll(): Promise<{ id: string; qr: string; secret: string }> {
  // a half-finished earlier attempt blocks a new one with the same name: clear it first
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `BN Kapital ${new Date().toISOString().slice(0, 10)}` });
  if (error) throw error;
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

const clean = (code: string) => code.replace(/\D/g, '').slice(0, 6);

/** step 2 (or every sign-in): the 6-digit code from the app */
export async function verify(factorId: string, code: string): Promise<void> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean(code) });
  if (error) throw error;
}

/** sign-in: check the code against the account's first verified factor */
export async function verifySignIn(code: string): Promise<void> {
  const [f] = await factors();
  if (!f) throw new Error('mfa_none');
  await verify(f.id, code);
}

export async function remove(factorId: string): Promise<void> {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw error;
}
