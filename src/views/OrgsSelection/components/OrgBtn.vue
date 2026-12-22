<template>

    <!-- `preview` : la même carte, inerte, pour l'aperçu de la fenêtre de création. -->
    <component
        :is="preview || locked ? 'div' : 'a'"
        ref="cardEl"
        :key="org.id"
        :data-org-id="isCreate || preview ? undefined : org.id"
        class="org-card group relative flex flex-col w-full h-[180px] bg-(--bg) border border-(--border-color) rounded-2xl overflow-hidden transition-all duration-300 transform"
        :class="{
            'cursor-pointer hover:-translate-y-1 hover:border-(--primary)/50 hover:shadow-[0_8px_30px_var(--shadow-elevated)] active:scale-95 active:duration-100': !preview && !locked,
            'org-card-opening': isOpening,
            'org-card-dimmed': openingOrgId && !isOpening,
        }"
        :aria-busy="isOpening || undefined"
        :aria-disabled="locked ? 'true' : undefined"
        :href="preview || locked ? undefined : (isCreate ? '#' : `/${org.id}`)"
        @click.prevent="onClick"
    >
        <!-- Création impossible : quota atteint. La carte reste à sa place et dit pourquoi. -->
        <div v-if="isCreate && locked" class="absolute inset-0 w-full h-full flex flex-col items-center justify-center border-2 border-dashed border-(--text)/10 bg-(--text)/3 gap-2 px-4 text-center">
            <div class="w-11 h-11 rounded-full bg-(--text)/10 flex items-center justify-center text-(--text2)">
                <i class="bi bi-lock text-lg"></i>
            </div>
            <span class="font-bold text-sm text-(--text2)">{{ org.name }}</span>
            <span class="text-xs text-(--text2)">{{ locked }}</span>
        </div>

        <!-- For Create Button -->
        <div v-else-if="isCreate" class="absolute inset-0 w-full h-full flex flex-col items-center justify-center border-2 border-dashed border-(--text)/10 hover:border-(--primary)/50 bg-(--text)/5 group-hover:bg-(--primary)/5 transition-colors gap-3">
            <div class="w-12 h-12 rounded-full bg-(--text)/10 flex items-center justify-center text-(--text)/50 group-hover:bg-(--primary) group-hover:text-white transition-all shadow-md">
                <i class="bi bi-plus-lg text-2xl"></i>
            </div>
            <span class="font-bold text-sm text-(--text2) group-hover:text-(--primary) transition-colors">{{ org.name }}</span>
        </div>

        <!-- Normal Card -->
        <div v-else class="w-full h-full flex flex-col">
            <!-- Banner / Logo area -->
            <div class="h-28 w-full relative overflow-hidden bg-gradient-to-br from-(--text)/5 to-transparent flex items-center justify-center border-b border-(--border-color)">
                <div v-if="loader" class="absolute inset-0 animate-pulse bg-(--text)/10"></div>
                <img
                    v-if="org.logo && org.logo.startsWith('data:') && !loader"
                    :src="org.logo"
                    :alt="org.name"
                    class="absolute w-full h-full object-cover opacity-20 blur-xl group-hover:opacity-40 transition-opacity"
                />

                <EntityIcon
                    :name="org.name"
                    :logo="org.logo"
                    :size="72"
                    :grayscale="loader"
                    class="z-10 rounded-xl shadow-xl border border-(--text)/10 bg-(--bg) group-hover:scale-105 transition-transform duration-300"
                />
            </div>

            <!-- Ouverture en cours : barre indéterminée en pied de carte (style.css, n'apparaît qu'après un court
                 délai pour ne pas clignoter quand l'organisation se charge instantanément) -->
            <div v-if="isOpening" class="org-card-progress" aria-hidden="true"><span /></div>

            <!-- Footer area -->
            <div class="p-4 flex-1 flex flex-col justify-center items-center">
                <span v-if="!loader" class="text-base font-bold truncate w-full text-center group-hover:text-(--primary) transition-colors" :class="preview && !org.name.trim() ? 'text-(--text2)' : 'text-(--text)'">
                    {{ org.name.trim() || placeholderName }}
                </span>
                <span v-else class="h-4 w-24 bg-(--text)/10 rounded animate-pulse mx-auto"></span>
            </div>
        </div>
    </component>

</template>

<script lang="ts" setup>

import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { openOrg, openingOrgId, setOrgOriginFrom } from '@/assets/orgOpen';
import EntityIcon from '@/components/common/EntityIcon.vue';

const props = defineProps<{
    org: any;
    loader?: boolean;
    isCreate?: boolean;
    /** Carte d'aperçu : ni lien ni survol. */
    preview?: boolean;
    /** Carte « Créer » éteinte : la raison affichée (ex. quota atteint). */
    locked?: string;
    /** Nom affiché par l'aperçu tant que le nom est vide. */
    placeholderName?: string;
}>();

/** `origin` : centre de la carte à l'écran, d'où la fenêtre de création peut sembler partir. */
const emit = defineEmits<{ click: [origin: { x: number; y: number }] }>();

const router = useRouter();
const cardEl = ref<HTMLElement | null>(null);
const isOpening = computed(() => openingOrgId.value === props.org.id);

const onClick = () => {
    if (props.preview || props.locked) return;
    if (props.isCreate) {
        const r = (cardEl.value as HTMLElement | null)?.getBoundingClientRect();
        emit('click', r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
        return;
    }
    handleClick();
};

const handleClick = () => {
    if (props.isCreate || openingOrgId.value) return;
    // La liste zoomera vers cette carte en partant (style.css, « Ouverture d'une organisation »).
    const page = cardEl.value?.closest('.org-list-page');
    if (cardEl.value && page) setOrgOriginFrom(cardEl.value, page);
    openOrg(router, props.org.id);
};

</script>
