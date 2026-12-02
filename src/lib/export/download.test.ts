import { afterEach, describe, expect, it, vi } from 'vitest';
import { deliver, isInAppBrowser, isIOS } from './download';

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  facebook: 'Mozilla/5.0 (Linux; Android 13; TECNO KI5k Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.0]'
};

describe('mobile file delivery', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('recognises iPhone/iPad (even iPad in desktop mode) and in-app browsers', () => {
    expect(isIOS(UA.iphone, 5)).toBe(true);
    expect(isIOS(UA.ipadDesktopMode, 5)).toBe(true);
    expect(isIOS(UA.ipadDesktopMode, 0)).toBe(false);          // a real Mac
    expect(isIOS(UA.androidChrome, 5)).toBe(false);
    expect(isInAppBrowser(UA.facebook)).toBe(true);
    expect(isInAppBrowser(UA.androidChrome)).toBe(false);
  });
  it('Android Chrome gets a real download (saved in Downloads), not a share sheet', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: UA.androidChrome, maxTouchPoints: 5, canShare: () => true, share: vi.fn() });
    URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await deliver(new Uint8Array([37, 80, 68, 70]), 'releve.pdf', 'application/pdf')).toBe('downloaded');
    expect(click).toHaveBeenCalledOnce();
    expect((navigator.share as unknown as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
  });
  it('iPhone gets the share sheet ("Save to Files")', async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, userAgent: UA.iphone, maxTouchPoints: 5, canShare: () => true, share });
    expect(await deliver(new Uint8Array([1]), 'releve.pdf', 'application/pdf')).toBe('shared');
    expect(share).toHaveBeenCalledOnce();
  });
  it('Facebook in-app browser without share support: tells the user to open Chrome instead of failing silently', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: UA.facebook, maxTouchPoints: 5, canShare: undefined });
    await expect(deliver(new Uint8Array([1]), 'releve.pdf', 'application/pdf')).rejects.toThrow('open_in_browser');
  });
});
