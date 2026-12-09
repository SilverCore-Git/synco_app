<template>
    <!-- Même cadre que les autres pages de paramètres : un seul défilement, celui de <main>. -->
    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="max-w-5xl mx-auto">
                <AIRuntimeSettings v-if="route.name === 'OrgSettingsAIRuntime'" />
                <AISecuritySettings v-else-if="route.name === 'OrgSettingsAISecurity'" />
                <PersonalProvidersAdmin v-else />
            </div>
        </main>
        <!-- Barre de confirmation d'une sous-page (Sécurité), téléportée ici : elle ne défile pas avec la page. -->
        <div id="ai-settings-footer" class="shrink-0"></div>
    </div>
</template>

<script lang="ts" setup>
/**
 * Sous-pages de Synco AI dans les paramètres de l'organisation (anciens onglets de AISettings.vue) :
 * fournisseurs des membres, runtime, sécurité. La page « Fournisseurs » reste AISettings.vue.
 */
import { useRoute } from 'vue-router';
import AIRuntimeSettings from './AIRuntimeSettings.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import PersonalProvidersAdmin from './components/PersonalProvidersAdmin.vue';

const route = useRoute();
</script>
