import { computed, ref } from 'vue';
import { httpV4Api } from '@/assets/e2eeV4/api';
import type { MigrationStatus } from '@/assets/e2eeV4/session';

/**
 * Migration vers l'E2EE v5 (D10, D13, D46) : calendrier du serveur et version du compte, partagés par l'écran de
 * déverrouillage, la fenêtre de migration (V5MigrationDialog.vue) et les Paramètres.
 */
const status = ref<MigrationStatus | null>(null);
/** Ouverture demandée depuis les Paramètres : la fenêtre surveille ce compteur. */
const requests = ref(0);

const open = computed(() => status.value?.open === true);
/** Le compte peut être mis à jour maintenant. Un compte legacy repasse d'abord en v3, à son déverrouillage. */
const available = computed(() => open.value && ['v2', 'v3', 'v4'].includes(status.value!.version));

/** Relit le calendrier. En cas d'échec, l'état connu est gardé : la fenêtre reviendra au prochain déverrouillage. */
async function refresh(): Promise<void> {
    try {
        status.value = await httpV4Api.migration();
    } catch (e) {
        console.warn('[E2EE v5] calendrier de migration indisponible :', e);
    }
}

export default function useE2eeMigration() {
    return { status, open, available, refresh, requests, requestMigration: () => { requests.value++; } };
}
