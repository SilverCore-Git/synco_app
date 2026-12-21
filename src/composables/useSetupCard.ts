import { computed, ref, type Ref } from 'vue';
import { openedOrg } from '@/assets/var';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { visibleParcours } from '@/views/OrgSpace/views/settings/setup/setupModel';
import { readSetupStates } from '@/views/OrgSpace/views/settings/setup/setupState';

/**
 * Carte « Configurer … » de l'accueil (SetupCard.vue) : masquée, jamais supprimée. Le bouton de l'en-tête de l'accueil
 * la réaffiche. État par organisation, gardé sur cet appareil ; partagé entre la carte et l'en-tête.
 */
const KEY = (orgId: string) => `synco-setup-card-hidden-${orgId}`;
const hiddenByOrg = ref<Record<string, boolean>>({});

const readHidden = (orgId: string): boolean => {
    if (!(orgId in hiddenByOrg.value)) {
        let v = false;
        try { v = localStorage.getItem(KEY(orgId)) === '1'; } catch { /* stockage indisponible */ }
        hiddenByOrg.value = { ...hiddenByOrg.value, [orgId]: v };
    }
    return hiddenByOrg.value[orgId]!;
};

export default function useSetupCard(orgId: Ref<string | undefined> = computed(() => openedOrg.value?.id)) {
    const { canSeeRoute } = useSettingsNav(orgId);

    const parcours = computed(() => (openedOrg.value ? visibleParcours(openedOrg.value) : []));
    const states = computed(() => (orgId.value ? readSetupStates(orgId.value, openedOrg.value?.activeModules) : {}));
    /** Il reste un parcours à faire, et l'on peut configurer. */
    const pending = computed(() => canSeeRoute('OrgSettingsSetup') && parcours.value.some(p => states.value[p.id]?.state !== 'done'));
    const hidden = computed(() => (orgId.value ? readHidden(orgId.value) : false));

    const setHidden = (v: boolean) => {
        const id = orgId.value;
        if (!id) return;
        hiddenByOrg.value = { ...hiddenByOrg.value, [id]: v };
        try { localStorage.setItem(KEY(id), v ? '1' : '0'); } catch { /* stockage indisponible */ }
    };

    return { parcours, states, pending, hidden, hide: () => setHidden(true), show: () => setHidden(false) };
}
