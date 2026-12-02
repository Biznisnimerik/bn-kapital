/**
 * App PIN (per user, per device). Protects a shared or lost phone:
 *  - the app opens locked, and locks again after 2 minutes in the background
 *  - money-out actions (withdrawal, pot payout, reversal) ask for the PIN
 *  - 5 wrong PINs: the PIN is erased and the account is signed out (password needed)
 * Only a PBKDF2-SHA256 hash (random salt, 100k iterations) is stored, never the PIN.
 */
const ITER = 100_000, MAX_FAILS = 5, IDLE_MS = 2 * 60_000;
interface Stored { salt: string; hash: string; iter: number }

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derive(pin: string, salt: Uint8Array, iter: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, 256));
}
/** constant-time string compare */
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
/* ---------- device unlock (fingerprint / Face ID / phone pattern or code) through WebAuthn ---------- */
interface Bio { id: string; key: string }
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** DER ECDSA signature -> raw r||s (64 bytes) for WebCrypto */
function derToRaw(der: Uint8Array): Uint8Array {
  let i = 2; if (der[1] & 0x80) i += der[1] & 0x7f;
  const part = () => { i++; const len = der[i++]; let v = der.slice(i, i + len); i += len; while (v.length > 32 && v[0] === 0) v = v.slice(1); const out = new Uint8Array(32); out.set(v, 32 - v.length); return out; };
  const r = part(), s2 = part(), raw = new Uint8Array(64); raw.set(r); raw.set(s2, 32); return raw;
}
export async function bioSupported(): Promise<boolean> {
  try { return !!window.PublicKeyCredential && isSecureContext && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}
export const validPin = (p: string) => /^\d{4,6}$/.test(p);

class Lock {
  uid = $state<string | null>(null);
  enabled = $state(false);
  locked = $state(false);
  /** pending "confirm with PIN" request (withdrawal, payout, reversal) */
  asking = $state<{ resolve: (ok: boolean) => void } | null>(null);
  /** called after too many wrong PINs (wired to sign-out by the app) */
  onLockout: () => void = () => {};
  #hiddenAt = 0;

  constructor() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.#hiddenAt = Date.now();
      else if (this.enabled && this.#hiddenAt && Date.now() - this.#hiddenAt > IDLE_MS) this.locked = true;
    });
  }
  #key = () => `bnk-pin-${this.uid}`;
  #failKey = () => `bnk-pin-fail-${this.uid}`;
  #stored(): Stored | null { try { return JSON.parse(get(this.#key()) ?? 'null'); } catch { return null; } }
  #bioKey = () => `bnk-bio-${this.uid}`;
  #bio(): Bio | null { try { return JSON.parse(get(this.#bioKey()) ?? 'null'); } catch { return null; } }
  bioEnabled = $state(false);

  attach(uid: string | null) {
    this.uid = uid;
    this.enabled = !!uid && !!this.#stored();
    this.bioEnabled = this.enabled && !!this.#bio();
    this.locked = this.enabled;
  }
  get failures(): number { return Number(get(this.#failKey()) ?? 0); }

  async setPin(pin: string): Promise<void> {
    if (!this.uid || !validPin(pin)) throw new Error('invalid_pin');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    set(this.#key(), JSON.stringify({ salt: b64(salt), hash: await derive(pin, salt, ITER), iter: ITER } satisfies Stored));
    set(this.#failKey(), null);
    this.enabled = true; this.locked = false;
  }
  clear() { if (!this.uid) return; set(this.#key(), null); set(this.#failKey(), null); set(this.#bioKey(), null); this.enabled = false; this.bioEnabled = false; this.locked = false; }

  /** Register this phone's own unlock (fingerprint, Face ID, pattern / screen code). Needs a PIN first (fallback). */
  async enableBio(label: string): Promise<void> {
    if (!this.uid || !this.enabled) throw new Error('pin_required');
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: rand(32), rp: { name: 'Biznis Nimerik Kapital', id: location.hostname },
      user: { id: new TextEncoder().encode(this.uid), name: label || 'BN Kapital', displayName: label || 'BN Kapital' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000, attestation: 'none' } }) as PublicKeyCredential | null;
    const pk = (cred?.response as AuthenticatorAttestationResponse | undefined)?.getPublicKey?.();
    if (!cred || !pk) throw new Error('bio_failed');
    set(this.#bioKey(), JSON.stringify({ id: b64(new Uint8Array(cred.rawId)), key: b64(pk) } satisfies Bio));
    this.bioEnabled = true;
  }
  disableBio() { set(this.#bioKey(), null); this.bioEnabled = false; }

  /** Ask the phone to verify the user; checks the signature with the stored public key (a fake "ok" is refused). */
  async checkBio(): Promise<boolean> {
    const b = this.#bio(); if (!b) return false;
    try {
      const challenge = rand(32);
      const a = await navigator.credentials.get({ publicKey: { challenge, rpId: location.hostname, userVerification: 'required', timeout: 60_000,
        allowCredentials: [{ type: 'public-key', id: unb64(b.id) as BufferSource, transports: ['internal'] }] } }) as PublicKeyCredential | null;
      if (!a) return false;
      const r = a.response as AuthenticatorAssertionResponse;
      const client = JSON.parse(new TextDecoder().decode(r.clientDataJSON));
      if (client.type !== 'webauthn.get' || client.challenge !== b64url(challenge) || client.origin !== location.origin) return false;
      const auth = new Uint8Array(r.authenticatorData);
      if ((auth[32] & 0x05) !== 0x05) return false;                       // user present + user verified
      const msg = new Uint8Array(auth.length + 32); msg.set(auth); msg.set(await sha256(new Uint8Array(r.clientDataJSON)), auth.length);
      const key = await crypto.subtle.importKey('spki', unb64(b.key) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(new Uint8Array(r.signature)) as BufferSource, msg as BufferSource);
      if (ok) set(this.#failKey(), null);
      return ok;
    } catch { return false; }
  }
  async unlockBio(): Promise<boolean> { const ok = await this.checkBio(); if (ok) this.locked = false; return ok; }

  /** true when correct. Counts failures; at MAX_FAILS the PIN is erased and onLockout() runs. */
  async check(pin: string): Promise<boolean> {
    const s = this.#stored();
    if (!s) return true;
    const ok = validPin(pin) && same(await derive(pin, unb64(s.salt), s.iter), s.hash);
    if (ok) { set(this.#failKey(), null); return true; }
    const n = this.failures + 1;
    set(this.#failKey(), String(n));
    if (n >= MAX_FAILS) { this.clear(); this.onLockout(); }
    return false;
  }
  async unlock(pin: string): Promise<boolean> { const ok = await this.check(pin); if (ok) this.locked = false; return ok; }

  /** Ask the PIN before a money-out action. Resolves true at once when no PIN is set. */
  confirm(): Promise<boolean> {
    if (!this.enabled) return Promise.resolve(true);
    return new Promise((resolve) => { this.asking?.resolve(false); this.asking = { resolve }; });
  }
  answer(ok: boolean) { const a = this.asking; this.asking = null; a?.resolve(ok); }
}
export const lock = new Lock();
export const PIN_MAX_FAILS = MAX_FAILS;
