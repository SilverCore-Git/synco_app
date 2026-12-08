import { inject } from 'vue';
import { PRIVACY_CONTEXT, type PrivacyContext } from '@/services/adminPrivacy';

export function usePrivacy(): PrivacyContext {
    const value = inject(PRIVACY_CONTEXT);
    if (!value) throw new Error('usePrivacy hors de PrivacyLayout');
    return value;
}

/** Classes partagées des écrans (style du panel admin de l'app). */
export const UI = {
    input: 'w-full bg-(--bg2) border border-(--text)/10 rounded-xl px-4 py-2.5 text-sm text-(--text) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/50 transition-all disabled:opacity-50',
    label: 'block text-xs font-black uppercase tracking-widest text-(--text2) mb-1.5',
    th: 'p-3 text-left text-[11px] font-black uppercase tracking-widest text-(--text2) whitespace-nowrap',
    td: 'p-3 text-sm text-(--text)',
    row: 'hover:bg-(--text)/[0.03] transition-colors',
    muted: 'text-xs text-(--text2)',
    ok: 'rounded-xl bg-green-500/10 border border-green-500/20 px-4 py-2.5 text-sm text-green-500 font-semibold',
} as const;
