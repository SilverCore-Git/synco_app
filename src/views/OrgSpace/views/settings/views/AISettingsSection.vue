<template>
    <div class="flex flex-col h-full w-full overflow-clip bg-(--bg3) text-(--text)">
        <!-- Même cadre que les autres pages de paramètres : un seul défilement, celui de <main>. Jamais de
             commentaire à la racine du template : la vue deviendrait un fragment que la <Transition> de
             SettingsLayout ne sait pas faire sortir. -->
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="mx-auto max-w-5xl">
                <!-- La règle « Mode runtime » est réglée dans AIRuntimeSettings, avec la même barre d'enregistrement. -->
                <AIRuntimeSettings v-if="part === 'runtime'" />
                <AISecuritySettings v-else :features="SECURITY_ONLY" :journal-features="POLICY_FEATURES" />
            </div>
        </main>
    </div>
</template>

<script lang="ts" setup>
/**
 * Pages Runtime et Sécurité de Synco AI dans les paramètres de l'organisation (voir settings.ts).
 * Chaque règle n'est réglable qu'à un endroit : l'accès web dans Recherche web, la transcription cloud dans Transcription, les fournisseurs privés dans Fournisseurs
 * privés, le mode runtime ici avec le runtime ; Sécurité garde les autres, et le journal de toutes.
 */
import AIRuntimeSettings from './AIRuntimeSettings.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import { POLICY_FEATURES, type PolicyFeature } from '@/services/aiFeaturePolicies';

withDefaults(defineProps<{ part?: 'runtime' | 'security' }>(), { part: 'security' });

/** Règles réglées ailleurs, sur la page de leur sujet. */
const SET_ELSEWHERE: readonly PolicyFeature[] = ['web_access', 'personal_ai_providers', 'runtime_mode', 'cloud_transcription'];
const SECURITY_ONLY = POLICY_FEATURES.filter(f => !SET_ELSEWHERE.includes(f));
</script>
