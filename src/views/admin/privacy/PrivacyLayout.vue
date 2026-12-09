<template>
    <div class="space-y-6">
        <header class="space-y-4">
            <div>
                <h2 class="text-2xl font-black tracking-tight flex items-center gap-3">
                    <span class="w-10 h-10 rounded-2xl bg-(--primary)/15 text-(--primary) flex items-center justify-center"><i class="bi bi-shield-check" aria-hidden="true"></i></span>
                    Données personnelles
                </h2>
                <p class="mt-2 text-sm text-(--text2) max-w-2xl">Ce que Synco conserve, pour combien de temps, et les demandes des personnes. Chaque action est journalisée côté serveur.</p>
            </div>
            <nav aria-label="Sections des données personnelles" class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                <router-link v-for="tab in TABS" :key="tab.to" :to="tab.to" exact-active-class="!bg-(--primary) !text-white"
                    class="whitespace-nowrap px-4 py-2 rounded-lg font-bold text-sm transition-colors bg-(--text)/5 text-(--text) hover:bg-(--text)/10">{{ tab.label }}</router-link>
            </nav>
        </header>

        <SkeletonRows v-if="loading" :rows="3" />
        <div v-else-if="error" class="space-y-3">
            <ErrorLine :message="error" />
            <button type="button" class="default" @click="start">Réessayer</button>
        </div>
        <router-view v-else-if="ready" />

        <DeviceConfirmHost />
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref } from 'vue';
import {
    PRIVACY_CONTEXT, errorMessage, loadAccess, privacyCall, useResource,
    type AccessInfo, type CatalogPayload, type PrivacyContext, type PrivacyRequest,
} from '@/services/adminPrivacy';
import { confirmWithDevice } from '@/composables/useDeviceConfirm';
import DeviceConfirmHost from './DeviceConfirmHost.vue';
import ErrorLine from './ErrorLine.vue';
import SkeletonRows from './SkeletonRows.vue';

const TABS = [
    { to: '/root/privacy', label: 'Vue d’ensemble' },
    { to: '/root/privacy/requests', label: 'Demandes' },
    { to: '/root/privacy/log', label: 'Journal des actions' },
] as const;

/**
 * Le serveur décide de tout (admin, référent) ; ici on lit seulement les droits (`GET /access`) pour l'affichage.
 * Tout l'état est dans ce composant et ses enfants : quitter la section le détruit (rien n'est gardé, PC166 §4.4).
 */
const access = ref<AccessInfo | null>(null);
const loading = ref(true);
const ready = ref(false);
const error = ref<string | null>(null);
const orgNames = new Map<string, string>();
const catalog = useResource(() => privacyCall<CatalogPayload>('/catalog'));

const context: PrivacyContext = {
    get access(): AccessInfo { return access.value ?? { referent: false, superAdmin: false }; },
    call: <T,>(path: string, request?: PrivacyRequest) => privacyCall<T>(path, request),
    orgNames,
    catalog,
    confirm: confirmWithDevice,
};
provide(PRIVACY_CONTEXT, context);

const start = async () => {
    loading.value = true;
    error.value = null;
    try {
        access.value = await loadAccess();
        ready.value = true;
        void catalog.load();
    } catch (e) {
        error.value = errorMessage(e);
    } finally {
        loading.value = false;
    }
};
onMounted(start);
onBeforeUnmount(() => { orgNames.clear(); access.value = null; catalog.data.value = null; });
</script>
