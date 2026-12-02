import { t } from '../state/ui.svelte';
import type { Key } from '../i18n';
export const freqLabel = (f: string, days: number | null): string => (f === 'custom' ? `${days} ${t('days')}` : t(`f_${f}` as Key));
