import { computed, ref, type Ref } from 'vue';
import { openedOrg, user } from '@/assets/var';
import { usePermissions } from '@/composables/usePermissions';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { parcoursFor } from '@/views/OrgSpace/views/settings/setup/setupModel';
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

    const { can } = usePermissions(orgId);
    // Seulement les parcours que ce membre peut faire : un parcours hors de ses droits ne serait jamais « fait ».
    const parcours = computed(() => {
        const org = openedOrg.value;
        if (!org) return [];
        return parcoursFor(org, !!user.value?.id && user.value.id === org.ownerId, p => can(p));
    });
    const states = computed(() => (orgId.value ? readSetupStates(orgId.value, openedOrg.value?.activeModules) : {}));
    /** Il reste un parcours à faire, et l'on peut configurer. */
    const pending = computed(() => canSeeRoute('OrgSettingsSetup') && parcours.value.length > 0 && parcours.value.some(p => states.value[p.id]?.state !== 'done'));
    const hidden = computed(() => (orgId.value ? readHidden(orgId.value) : false));

    const setHidden = (v: boolean) => {
        const id = orgId.value;
        if (!id) return;
        hiddenByOrg.value = { ...hiddenByOrg.value, [id]: v };
        try { localStorage.setItem(KEY(id), v ? '1' : '0'); } catch { /* stockage indisponible */ }
    };

    return { parcours, states, pending, hidden, hide: () => setHidden(true), show: () => setHidden(false) };
}
