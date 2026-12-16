import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { openedOrg } from '@/assets/var';
import type { Thread } from '@/types/types';
import { useCallTranscription } from '@/composables/useCallTranscription';

/**
 * Le panneau de transcription concerne le salon de l'appel en cours : ces valeurs disent s'il a sa place sur la page
 * affichée (`here`), s'il y est ouvert (`shown`), et quel est ce salon (`thread`, pour le menu ⋯ de son en-tête).
 * Partagé par le panneau (OrgLayout), son bouton et l'en-tête du salon (ThreadLayout), qui se passent la main.
 */
export function useTranscriptPanelHere() {
    const route = useRoute();
    const { panelOpen, panelAvailable, threadId } = useCallTranscription();

    const here = computed(() => !!threadId.value && route.params.threadId === threadId.value && panelAvailable.value);
    const shown = computed(() => here.value && panelOpen.value);
    const thread = computed<Thread | null>(() => {
        const org = openedOrg.value;
        if (!org || !threadId.value) return null;
        const all = [...(org.spaces ?? []).flatMap(s => s.threads ?? []), ...(org.home?.threads ?? [])];
        return all.find(t => t.id === threadId.value) ?? null;
    });
    return { here, shown, thread };
}
