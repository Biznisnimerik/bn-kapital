import { describe, it, expect, vi, afterEach } from 'vitest';
import { uuid } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
describe('uuid', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('gives a v4 uuid', () => expect(uuid()).toMatch(V4));
  it('works without crypto.randomUUID (old Android WebView, plain http)', () => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => globalThis.Math && a.map((_, i) => (i * 37 + 11) % 256) && (a.set(a.map((_, i) => (i * 37 + 11) % 256)), a) });
    const a = uuid(); expect(a).toMatch(V4);
  });
  it('works with no crypto at all', () => {
    vi.stubGlobal('crypto', undefined);
    expect(uuid()).toMatch(V4); expect(uuid()).not.toBe(uuid());
  });
});
