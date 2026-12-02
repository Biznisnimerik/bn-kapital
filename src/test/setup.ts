import 'fake-indexeddb/auto';
// jsdom has no <dialog> modal support or matchMedia: minimal stand-ins
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
if (!window.matchMedia) (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
// Node >= 22 exposes an experimental global localStorage that shadows jsdom's and throws without --localstorage-file
if (typeof globalThis.localStorage?.getItem !== 'function') {
  const m = new Map<string, string>();
  const ls = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
}
