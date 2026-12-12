<template>
    <div class="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-4" @mousedown.self="emitCancel">
        <div class="w-full max-w-lg rounded-2xl bg-(--bg2) text-(--text) shadow-2xl p-5 space-y-4" role="dialog" aria-modal="true" :aria-labelledby="titleId">
            <div class="flex items-start gap-3">
                <div class="h-11 w-11 shrink-0 rounded-xl flex items-center justify-center text-xl" :class="feature === 'web_access' ? 'bg-sky-500/15 text-sky-500' : 'bg-amber-500/15 text-amber-500'">
                    <i :class="feature === 'web_access' ? 'bi bi-globe2' : 'bi bi-robot'" />
                </div>
                <div class="min-w-0 flex-1">
                    <h2 :id="titleId" class="text-lg font-bold leading-snug">{{ feature === 'web_access' ? 'Activer l’accès web pour vous' : 'Activer le mode autonome pour vous' }}</h2>
                    <p class="mt-0.5 text-sm text-(--text2)">Vous avez accepté ce changement proposé par Synco AI. Lisez l’avertissement : rien n’est activé sans votre accord ici.</p>
                </div>
            </div>
            <WebAccessWarning v-if="feature === 'web_access'" :provider-name="providerName" :via="via" @cancel="emitCancel" @confirm="props.onConfirm?.()" />
            <AutonomyWarning v-else @cancel="emitCancel" @confirm="props.onConfirm?.()" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import AutonomyWarning from '@/components/windows/aiSettings/AutonomyWarning.vue';
import WebAccessWarning from '@/components/windows/aiSettings/WebAccessWarning.vue';

/**
 * Avertissement OFFICIEL versionné (12 §11.3) ouvert à l'exécution d'une action `ai.self.opt_in` qui active une
 * fonctionnalité (relecture I3) : mêmes textes et même case « J'ai compris » non précochée que les réglages IA ; la
 * `warningVersion` n'est envoyée qu'après « Activer ». Monté par `optInWarningHost.ts`.
 */
const props = defineProps<{ feature: 'web_access' | 'autonomous_mode'; providerName: string; via?: 'runtime' | 'api' | null; onConfirm?: () => void; onCancel?: () => void }>();
const titleId = `optin-${Math.random().toString(36).slice(2, 8)}`;
const emitCancel = () => props.onCancel?.();
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emitCancel(); };
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>
