<template>
    <div class="flex flex-col h-full w-full overflow-clip bg-(--bg3) text-(--text)">
        <!-- Même cadre que les autres pages de paramètres : un seul défilement, celui de <main>. Jamais de
             commentaire à la racine du template : la vue deviendrait un fragment que la <Transition> de
             SettingsLayout ne sait pas faire sortir. -->
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="max-w-5xl mx-auto">
                <AIRuntimeSettings v-if="route.name === 'OrgSettingsAIRuntime'" />
                <AISecuritySettings v-else-if="route.name === 'OrgSettingsAISecurity'" />
                <div v-else class="space-y-10">
                    <div>
                        <h3 class="text-2xl font-black text-(--text) mb-2">Fournisseurs des membres</h3>
                        <p class="text-sm text-(--text2) max-w-2xl">
                            Choisissez qui peut brancher sa propre clé ou son propre serveur. Vous voyez ensuite qui a ajouté quoi,
                            jamais la clé ni l'usage. Bloquer un fournisseur l'interdit aussitôt et efface sa clé ; le membre voit
                            seulement qu'il est interdit par l'administrateur, et peut le supprimer.
                        </p>
                    </div>
                    <!-- Qui peut en ajouter : la même politique que dans Sécurité, réglable aussi ici. -->
                    <AISecuritySettings :features="['personal_ai_providers']" embedded />
                    <PersonalProvidersAdmin />
                </div>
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
