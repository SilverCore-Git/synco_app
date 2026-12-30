<template>
    <!-- Suite d'une erreur de chiffrement : la page de doc, puis le relevé technique en mode développeur. -->
    <div v-if="help || (devMode && details?.length)" class="mt-1 text-xs font-normal">
        <a v-if="help" :href="help" target="_blank" rel="noopener noreferrer" class="help">En savoir plus</a>
        <div v-if="devMode && details?.length" class="mt-2 rounded-lg bg-(--text)/5 text-(--text2)" data-dev-details>
            <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 p-2 pb-1">
                <template v-for="d in details" :key="d.label">
                    <dt>{{ d.label }}</dt>
                    <dd class="min-w-0 text-(--text) wrap-anywhere select-text">{{ d.value }}</dd>
                </template>
            </dl>
            <button type="button" class="copy" @click.stop="copy">
                <i class="bi" :class="copied ? 'bi-check-lg' : 'bi-copy'" aria-hidden="true" />
                {{ copied ? 'Détails copiés' : 'Copier les détails' }}
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import useSettingsItem from '@/composables/useSettingsItem';
import { detailsAsText } from '@/assets/utils/cryptoErrors';
import type { CryptoErrorDetail } from '@/types/types';

const props = defineProps<{
    helpUrl?: string;
    details?: CryptoErrorDetail[];
}>();

/** Notre documentation seulement : un résultat de recherche affiche des messages tels que servis. */
const help = computed(() => props.helpUrl?.startsWith('https://docs.synco.one/') ? props.helpUrl : undefined);

const { Item: devMode } = useSettingsItem('devMode', false);

const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(timer));

async function copy() {
    try {
        await navigator.clipboard.writeText(detailsAsText(props.details ?? []));
        copied.value = true;
        clearTimeout(timer);
        timer = setTimeout(() => { copied.value = false; }, 1500);
    } catch { /* presse-papiers refusé : le texte reste sélectionnable */ }
}
</script>

<style scoped>
.help { color: var(--primary); text-decoration: underline; text-underline-offset: 2px; border-radius: 0.25rem; }
.help:hover { color: var(--text); }
.copy { display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.25rem 0.5rem 0.5rem; border-radius: 0.375rem; }
.copy:hover { color: var(--text); }
.help:focus-visible, .copy:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
</style>
