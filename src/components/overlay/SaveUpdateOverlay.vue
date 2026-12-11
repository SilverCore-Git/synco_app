<template>

    <Teleport to="body" :disabled="!teleport">
        <!-- Apparition : monte depuis le bas de la fenêtre ; disparition : redescend. Rien si les animations sont
             coupées (Paramètres › Apparence) ou que le système demande moins de mouvement. -->
        <Transition name="save-slide" :css="animationsEnabled">

            <div
                v-if="show"
                class="save-overlay"
                :class="[{ 'is-nudged': nudged }, teleport ? 'is-page' : '']"
                role="status"
                aria-live="polite"
            >

                <div class="flex items-center gap-3 min-w-0">
                    <div class="relative flex h-2 w-2 shrink-0">
                        <span v-if="animationsEnabled" class="animate-ping absolute inline-flex h-full w-full rounded-full bg-(--primary) opacity-75" />
                        <span class="relative inline-flex rounded-full h-2 w-2 bg-(--primary)" />
                    </div>
                    <span class="text-sm font-medium text-(--text) tracking-tight line-clamp-2" :title="message || undefined">
                        {{ message || (nudged ? 'Enregistrez ou annulez avant de quitter' : 'Modifications non enregistrées') }}
                    </span>
                </div>

                <div class="flex items-center gap-2 shrink-0">
                    <button type="button" class="default" :disabled="saving" @click="emit('close')">
                        Annuler
                    </button>
                    <button type="button" class="primary" :class="saving ? 'loader' : ''" :disabled="saving" @click="emit('save')">
                        Enregistrer
                    </button>
                </div>

            </div>

        </Transition>
    </Teleport>

</template>

<script setup lang="ts">
/**
 * Barre « Modifications non enregistrées » : Annuler ou Enregistrer. `attention` (compteur) la fait trembler,
 * par exemple quand `useUnsavedChanges` empêche de quitter la page. `teleport` : posée sur <body> et centrée
 * dans la fenêtre (pages de paramètres) ; sans, elle reste dans son conteneur (fenêtre Paramètres d'un espace).
 */
import { ref, watch } from 'vue';
import useMotion from '@/composables/useMotion';

const props = withDefaults(defineProps<{
    show: boolean;
    saving?: boolean;
    message?: string | null;
    attention?: number;
    teleport?: boolean;
}>(), { saving: false, message: null, attention: 0, teleport: false });
const emit = defineEmits(['close', 'save']);

const { animationsEnabled } = useMotion();
const nudged = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(() => props.attention, () => {
    nudged.value = false;
    clearTimeout(timer);
    // Relancé même si déjà secouée : on retire la classe une frame, puis on la remet.
    requestAnimationFrame(() => { nudged.value = true; timer = setTimeout(() => { nudged.value = false; }, 2500); });
});
watch(() => props.show, s => { if (!s) nudged.value = false; });
</script>

<style scoped>
.save-overlay {
    position: fixed;
    bottom: 3.5rem;
    left: 50%;
    translate: -50% 0;
    width: min(90%, 580px);
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.5rem 0.5rem 0.5rem 1.25rem;
    border-radius: 1rem;
    background: color-mix(in srgb, var(--bg2) 88%, transparent);
    backdrop-filter: blur(12px);
    border: 1px solid color-mix(in srgb, var(--text) 10%, transparent);
    box-shadow: 0 20px 50px var(--shadow-elevated, rgba(0, 0, 0, 0.35));
    transition: border-color 0.2s;
}
/* Pages de paramètres : au-dessus du contenu et des popups ordinaires, sous les fenêtres modales (2000). */
.save-overlay.is-page { z-index: 1600; bottom: 1.5rem; }
.save-overlay.is-nudged { border-color: var(--primary); animation: save-nudge 0.42s ease-in-out; }
@keyframes save-nudge {
    0%, 100% { transform: translateX(0); }
    20% { transform: translateX(-8px); }
    40% { transform: translateX(7px); }
    60% { transform: translateX(-5px); }
    80% { transform: translateX(3px); }
}
.save-slide-enter-active { transition: transform 0.38s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.24s ease-out; }
.save-slide-leave-active { transition: transform 0.26s cubic-bezier(0.4, 0, 1, 1), opacity 0.2s ease-in; }
/* Hors de l'écran par le bas : sa hauteur plus l'écart au bord. */
.save-slide-enter-from, .save-slide-leave-to { transform: translateY(calc(100% + 4rem)); opacity: 0; }
:global(html.motion-off) .save-overlay.is-nudged { animation: none; }
@media (prefers-reduced-motion: reduce) { .save-overlay.is-nudged { animation: none; } }
</style>
