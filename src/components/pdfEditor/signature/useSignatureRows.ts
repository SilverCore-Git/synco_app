import { computed, watch } from 'vue';
import { useSignature, useSignatureState } from '@embedpdf/vue/signature';

/** Une signature du PDF telle qu'on l'affiche : qui, quand, et ce qu'elle vaut. */
export interface SignatureRow {
    key: string;
    name: string;
    date: string;
    timestamped: boolean;
    icon: string;
    color: string;
    label: string;
}

const formatDate = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
};

/**
 * Les signatures du PDF : qui a signé, quand, et ce que vaut chaque signature (intégrité, cachet reconnu,
 * horodatage), d'après la validation du moteur contre les ancres épinglées. Lance la vérification à l'ouverture,
 * puis après chaque nouvelle signature (une seule fois pour tous ceux qui s'en servent : le moteur la partage).
 */
export function useSignatureRows() {
    const signature = useSignature();
    const { signatures, status } = useSignatureState();

    let validated = -1;
    watch([status, () => signatures.value.length], ([s, count]) => {
        if (s !== 'ready' || count === validated) return;
        validated = count;
        if (count > 0 && signatures.value.some((sig) => sig.signed && !sig.verdict)) void signature.validate().catch(() => undefined);
    }, { immediate: true });

    return computed<SignatureRow[]>(() => signatures.value
        .filter((s) => s.signed && s.kind === 'signature')
        .map((s) => {
            const v = s.verdict;
            const base = { key: String(s.index), name: s.signer.name || 'signataire inconnu', date: formatDate(s.signer.signedAt), timestamped: !!v?.timestamp && v.timestamp.summary === 'valid' };
            if (!v) return { ...base, icon: 'bi-hourglass-split', color: 'var(--text2)', label: 'vérification…' };
            if (v.summary === 'valid') return { ...base, icon: 'bi-patch-check-fill', color: 'var(--primary)', label: 'signature valide, document intact' };
            if (v.summary === 'valid-untrusted') return { ...base, icon: 'bi-patch-exclamation', color: '#d9a400', label: 'document intact, cachet non reconnu' };
            if (v.summary === 'invalid') return { ...base, icon: 'bi-x-octagon-fill', color: '#e5484d', label: 'signature invalide : le document a été modifié' };
            return { ...base, icon: 'bi-question-circle', color: 'var(--text2)', label: 'vérification incomplète' };
        }));
}
