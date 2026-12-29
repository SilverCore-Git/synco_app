import { inject, type InjectionKey, type Ref } from 'vue';
import type { PdfCursor } from '@/services/pdfEditor/pdfSync';
import type { PdfPeer } from '@/composables/usePdfSession';

/**
 * Présence des autres participants, fournie par PdfEditor aux composants de la page (curseurs, avatars) et
 * reçue d'eux (notre curseur). Vide hors session.
 */
export interface PdfPresence {
    peers: Readonly<Ref<ReadonlyMap<string, PdfPeer>>>;
    cursors: Readonly<Ref<ReadonlyMap<string, PdfCursor | null>>>;
    displayName: (userId: string) => string;
    colorOf: (userId: string) => string;
    /** Notre curseur : page et position relative (0–1), ou `null` hors des pages. */
    setCursor: (cursor: PdfCursor | null) => void;
}

export const PdfPresenceKey: InjectionKey<PdfPresence> = Symbol('pdf-presence');

export const usePdfPresence = (): PdfPresence | null => inject(PdfPresenceKey, null);
