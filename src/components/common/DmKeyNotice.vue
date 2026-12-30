<template>

    <div v-if="state !== 'ready'" class="mb-2 flex items-start gap-2 px-3 py-2 rounded-xl bg-(--bg2) border border-(--text)/10 text-xs text-(--text2) leading-relaxed" role="status">
        <i class="bi bi-hourglass-split mt-0.5 shrink-0" />
        <span class="flex-1">{{ failed ? "La nouvelle clé n'a pas pu être créée. Réessayez." : text }}</span>
        <button class="second text-xs shrink-0" :disabled="renewing" @click="confirming = true">
            {{ renewing ? 'Création…' : 'Créer une nouvelle clé' }}
        </button>

        <ConfirmDelete
            :show="confirming"
            item-name=""
            title="Créer une nouvelle clé ?"
            :message="state === 'unusable'
                ? 'Vous pourrez de nouveau échanger ici. Votre contact garde ses anciens messages ; ceux que vous ne pouvez plus lire resteront illisibles pour vous.'
                : 'Vous pourrez de nouveau écrire tous les deux. Les anciens messages restent lisibles.'"
            extra-warning="Si l'application de votre contact n'est pas à jour, il faudra la mettre à jour pour ouvrir les pièces jointes de cette conversation."
            button-text="Créer la clé"
            @cancel="confirming = false"
            @confirm="create"
        />
    </div>

</template>

<script lang="ts" setup>

// Clé d'une conversation privée pas encore prouvée sur cet appareil, ou qui ne s'y ouvre plus : ce qui attend, et l'issue.
import { computed, ref, watch } from 'vue';
import ConfirmDelete from './ConfirmDelete.vue';
import type { DmKeyState } from '@/composables/useDmKey';

const props = defineProps<{
    state: DmKeyState;
    /** Faux (compte v4) : seules les pièces jointes attendent. */
    textBlocked: boolean;
    renewing: boolean;
    renew: () => Promise<void>;
}>();

const confirming = ref(false);
const failed = ref(false);
watch(() => props.state, () => { failed.value = false; });

const text = computed(() => {
    const what = props.textBlocked ? 'écrire' : 'envoyer des pièces jointes';
    if (props.state === 'unusable') return `Cet appareil ne peut pas ouvrir la clé de cette conversation. Créez-en une nouvelle pour ${what}.`;
    return `Cet appareil attend la confirmation de la clé de cette conversation. Vous pourrez ${what} dès que votre contact, ou un autre de vos appareils, l'ouvrira avec une version à jour de Synco.`;
});

const create = async () => {
    confirming.value = false;
    failed.value = false;
    try {
        await props.renew();
    } catch (e) {
        console.error('[E2EE] Nouvelle clé de conversation impossible :', e);
        failed.value = true;
    }
};

</script>
