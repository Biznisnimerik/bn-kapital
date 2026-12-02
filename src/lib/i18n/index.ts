import { ht, type Key } from './ht';
import { fr } from './fr';
import { en } from './en';
export type Lang = 'ht' | 'fr' | 'en';
export type { Key };
export const dicts: Record<Lang, Record<Key, string>> = { ht, fr, en };
export const LANGS: { code: Lang; label: string }[] = [{ code: 'ht', label: 'KR' }, { code: 'fr', label: 'FR' }, { code: 'en', label: 'EN' }];
