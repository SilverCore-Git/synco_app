import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { openedOrg } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import { useAgentDock } from '@/composables/useAgentDock';
import { useCallTranscription } from '@/composables/useCallTranscription';
import { MERGED_FILE_NAME } from '@/services/callTranscript/markdown';
import { findMergedFile } from '@/services/callTranscript/spaceFiles';

/** Une seule opération « Résumer » à la fois, partagée entre le direct et l'historique. */
const summarizing = ref('');

/**
 * Actions communes au panneau de transcription (onglets Direct et Précédentes) : ouvrir le dossier enregistré dans
 * les fichiers de l'espace, le confier à Synco AI pour un résumé et des tâches, et l'avatar d'une personne.
 */
export function useTranscriptActions() {
    const router = useRouter();
    const toast = useToast();
    const { orgId, spaceId } = useCallTranscription();

    const openFolder = (folderId: string) => {
        router.push({ name: 'SpaceFiles', params: { orgId: orgId.value, spaceId: spaceId.value }, query: { showView: '1', folderId } });
    };

    /** `key` : identifiant de l'opération en cours (la transcription), pour l'état « en cours » du bouton. */
    const summarize = async (folderId: string, key: string) => {
        if (summarizing.value) return;
        summarizing.value = key;
        try {
            const file = await findMergedFile(spaceId.value, folderId, MERGED_FILE_NAME);
            if (!file) { toast.show('La transcription complète est introuvable dans les fichiers', 'error'); return; }
            // Une conversation Synco AI avec le fichier joint ; les tâches passent par les outils habituels et leur carte de plan.
            useAgentDock().openConversation({
                orgId: orgId.value,
                title: 'Résumé de la transcription',
                context: { kind: 'file', id: file.id, name: file.originalName, spaceId: spaceId.value, detail: "Transcription d'appel" },
                prompt: "Résume cette transcription d'appel, puis propose les tâches à créer.",
            });
        } catch {
            toast.show("Impossible d'ouvrir la conversation", 'error');
        } finally {
            summarizing.value = '';
        }
    };

    const avatarOf = (userId: string): string => {
        const u = openedOrg.value?.members?.find(m => String(m.userId) === userId)?.user;
        return u?.avatarUrl || defaultAvatar(u?.name || '');
    };

    return { openFolder, summarize, summarizing, avatarOf };
}
