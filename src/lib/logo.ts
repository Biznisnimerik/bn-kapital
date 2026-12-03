import { supabase } from './supabase';
import { compressImage } from './ui/image';

/**
 * Business logo: stored in the public bucket biz-logos (<workspace id>/logo-<stamp>.jpg), printed on receipts, PDFs
 * and the client page. A small copy (data URL) is kept on the phone so receipts keep the logo offline.
 */
const BUCKET = 'biz-logos';
const cacheKey = (path: string) => `bnk-logo:${path}`;

export const logoUrl = (path: string | null | undefined): string | null =>
  path ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null;

/** The logo as a data URL (from the phone cache, else downloaded once and cached). null when none or unreachable. */
export async function logoDataUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  try { const c = localStorage.getItem(cacheKey(path)); if (c) return c; } catch { /* storage unavailable */ }
  try {
    const r = await fetch(logoUrl(path) as string);
    if (!r.ok) return null;
    const blob = await r.blob();
    const data: string = await new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => ko(f.error); f.readAsDataURL(blob); });
    try { localStorage.setItem(cacheKey(path), data); } catch { /* full: keep working without cache */ }
    return data;
  } catch { return null; }
}

/** The logo ready to draw on a canvas (receipt image). */
export async function logoImage(path: string | null | undefined): Promise<HTMLImageElement | null> {
  const src = await logoDataUrl(path);
  if (!src) return null;
  const img = new Image();
  try { await new Promise<void>((ok, ko) => { img.onload = () => ok(); img.onerror = () => ko(new Error('logo')); img.src = src; }); return img; } catch { return null; }
}

/** Shrink (max 400 px, white background), upload into the business folder, return the stored path. */
export async function uploadLogo(workspaceId: string, file: File, oldPath?: string | null): Promise<string> {
  const blob = await compressImage(file, 400, 0.9);
  if (blob.size > 300 * 1024) throw new Error('image_too_big');
  const path = `${workspaceId}/logo-${Date.now().toString(36)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error('upload_refused');
  if (oldPath) void supabase.storage.from(BUCKET).remove([oldPath]);
  return path;
}

export async function removeLogo(path: string | null | undefined) {
  if (!path) return;
  try { localStorage.removeItem(cacheKey(path)); } catch { /* ignore */ }
  void supabase.storage.from(BUCKET).remove([path]);
}
