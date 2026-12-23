import { createCapabilityToken, definePlugin } from '@embedpdf/vue/runtime';
import { isLocalDocument, type ClientDocumentSync } from '@embedpdf/engine';

/**
 * Accès à la synchronisation des annotations du document ouvert (`sync: 'client'` à l'ouverture) :
 * `onChange` (écritures locales), `apply` (celles des autres), `snapshot` (état complet pour un arrivant).
 * EmbedPDF ne l'expose pas aux composants ; ce plugin de document le lit sur son handle moteur.
 */
export interface PdfSyncCapability {
    /** La synchronisation du document, ou `null` s'il n'a pas été ouvert en mode client. */
    sync(): ClientDocumentSync | null;
}

export const PdfSyncToken = createCapabilityToken<PdfSyncCapability>('synco-pdf-sync');

export const pdfSyncPlugin = definePlugin<void, PdfSyncCapability>({
    id: 'synco-pdf-sync',
    token: PdfSyncToken,
    scope: 'document',
    create: (ctx) => ({
        api: {
            sync: () => {
                // Le handle direct du moteur, pas `ctx.doc` : ce dernier est une enveloppe propre au plugin, et
                // `onChange` n'y voit pas les écritures faites par le plugin d'annotations.
                const doc = ctx.documentHandle();
                if (!doc) return null;
                return isLocalDocument(doc) && doc.sync.order === 'client' ? doc.sync : null;
            },
        },
    }),
});
