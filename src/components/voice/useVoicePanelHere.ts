import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { openedOrg } from '@/assets/var';
import type { Thread } from '@/types/types';
import useLiveKit from '@/composables/useLiveKit';
import { useCallTranscription } from '@/composables/useCallTranscription';

/**
 * La barre de l'appel (VoiceCallPanel.vue) concerne le salon vocal où l'on est connecté : ces valeurs disent si elle a
 * sa place sur la page affichée (`here` : on regarde ce salon et on est dans son appel), si elle y est ouverte
 * (`shown`), et quel est ce salon (`thread`, pour le menu ⋯ de son en-tête). Partagé par la barre (OrgLayout), son
 * bouton et l'en-tête du salon (ThreadLayout), qui se passent la main.
 */
export function useVoicePanelHere() {
    const route = useRoute();
    const { room, isConnected } = useLiveKit();
    const { panelOpen } = useCallTranscription();

    /** Identifiant du salon de l'appel en cours : le nom de la room LiveKit est l'id du salon. */
    const callThreadId = computed(() => (isConnected.value ? room.value?.name ?? '' : ''));
    const here = computed(() => !!callThreadId.value && route.params.threadId === callThreadId.value);
    const shown = computed(() => here.value && panelOpen.value);
    const thread = computed<Thread | null>(() => {
        const org = openedOrg.value;
        if (!org || !callThreadId.value) return null;
        const all = [...(org.spaces ?? []).flatMap(s => s.threads ?? []), ...(org.home?.threads ?? [])];
        return all.find(t => t.id === callThreadId.value) ?? null;
    });
    return { here, shown, thread, callThreadId };
}
