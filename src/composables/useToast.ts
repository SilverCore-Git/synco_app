import { ref } from 'vue';
import type { CryptoErrorDetail } from '@/types/types';
import { cryptoErrorInfo, isCryptoError, technicalDetails, type CryptoErrorSubject } from '@/assets/utils/cryptoErrors';

export interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
  duration?: number;
  // Toasts génériques (validation, erreur réseau, etc.) ne doivent pas
  // sonner à chaque affichage — seuls certains toasts adossés à une vraie
  // notification serveur (ex: demande d'accès agenda) le demandent
  // explicitement, cf. showToastNotification() dans useNotification.ts.
  playSound?: boolean;
  /** « En savoir plus » : page de la documentation. */
  helpUrl?: string;
  /** Relevé technique, montré seulement en mode développeur. */
  details?: CryptoErrorDetail[];
}

const toasts = ref<Toast[]>([]);
let nextId = 0;

export const useToast = () => {

    const show = (message: string, type: Toast['type'] = 'success', duration = 3000, playSound = false, extra: Pick<Toast, 'helpUrl' | 'details'> = {}) => {

        const id = nextId++;
        toasts.value.push({ id, message, type, duration, playSound, ...extra });

        setTimeout(() => {
            remove(id);
        }, duration);
        
    };

    /**
     * Erreur qui peut venir du chiffrement : phrase claire et lien vers la doc si c'est le cas, sinon `fallback`. Le relevé
     * technique suit dans les deux cas (mode développeur).
     */
    const showError = (e: unknown, fallback: string, subject: CryptoErrorSubject = 'file') => {
        if (!isCryptoError(e)) return show(fallback, 'error', 5000, false, { details: technicalDetails(e) });
        const info = cryptoErrorInfo(subject, e);
        show(`${info.title}. ${info.text}`, 'error', 10000, false, { helpUrl: info.helpUrl, details: info.details });
    };

    const remove = (id: number) => {
        toasts.value = toasts.value.filter(t => t.id !== id);
    };

    return { toasts, show, showError, remove };

};