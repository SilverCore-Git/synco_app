<template>
    <!-- Identifiant technique, montré seulement en mode développeur (Paramètres › Apparence). Un clic le copie entier. -->
    <!-- Un span (role="button") et pas un <button> : il se pose aussi dans une rangée qui est elle-même un bouton. -->
    <span
        v-if="devMode && id"
        role="button"
        tabindex="0"
        class="dev-id"
        :title="`${label ? `${label} : ` : ''}${id} (cliquer pour copier)`"
        :aria-label="`Copier ${label ?? 'l’identifiant'} ${id}`"
        @click.stop.prevent="copy"
        @keydown.enter.stop.prevent="copy"
        @keydown.space.stop.prevent="copy"
    >
        <span v-if="label" class="dev-id-label">{{ label }}</span>
        <span class="dev-id-value">{{ full ? id : short }}</span>
        <i class="bi bi-copy" aria-hidden="true" />
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import useSettingsItem from '@/composables/useSettingsItem';
import { useToast } from '@/composables/useToast';

const props = defineProps<{
    id: string | null | undefined;
    /** « rôle », « invitation »… quand l'objet n'est pas évident à côté. */
    label?: string;
    /** Montrer l'identifiant entier (clés courtes, comme ORG_MEMBERS) plutôt que ses premiers caractères. */
    full?: boolean;
}>();

const { Item: devMode } = useSettingsItem('devMode', false);
const toast = useToast();

const short = computed(() => {
    const id = props.id ?? '';
    return id.length > 12 ? `${id.slice(0, 10)}…` : id;
});

async function copy() {
    if (!props.id) return;
    try {
        await navigator.clipboard.writeText(props.id);
        toast.show('Identifiant copié.', 'success');
    } catch {
        toast.show("L'identifiant n'a pas pu être copié.", 'error');
    }
}
</script>

<style scoped>
.dev-id {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    max-width: 100%;
    height: 1.375rem;
    padding: 0 0.5rem;
    border-radius: 0.375rem;
    border: 1px dashed color-mix(in srgb, var(--text) 25%, transparent);
    background: color-mix(in srgb, var(--text) 4%, transparent);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.6875rem;
    color: var(--text2);
    white-space: nowrap;
    flex-shrink: 0;
    cursor: copy;
    vertical-align: middle;
}
.dev-id:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.dev-id:hover { color: var(--text); border-color: color-mix(in srgb, var(--text) 45%, transparent); }
.dev-id-label { font-family: inherit; opacity: 0.7; }
.dev-id-value { overflow: hidden; text-overflow: ellipsis; }
.dev-id .bi { font-size: 0.625rem; }
</style>
