<template>
    <!-- Cadre commun des cartes du gestionnaire de fichiers (fichier, dossier, référence, ligne de création) :
         même fond, bordure et états partout. Le contenu (vignette, nom, actions) vient du slot. -->
    <div
        class="max-w-full group flex items-center gap-3 p-3 bg-(--bg2)/40 border rounded-xl transition-all shadow-sm select-none"
        :class="stateClasses"
    >
        <slot />
    </div>
</template>

<script setup lang="ts">

import { computed } from 'vue';

const props = withDefaults(defineProps<{
    selected?: boolean;
    /** Menu de la carte ouvert : même rendu que le survol. */
    highlighted?: boolean;
    /** Carte en cours de glisser-déposer. */
    dimmed?: boolean;
    /** Dossier survolé pendant un glisser-déposer. */
    dropTarget?: boolean;
    /** Carte en saisie (création ou renommage en place). */
    editing?: boolean;
    invalid?: boolean;
    /** Survol et pointeur de clic ; faux pour une carte en saisie. */
    interactive?: boolean;
}>(), { interactive: true });

const stateClasses = computed(() => {
    const c: string[] = [];
    if (props.interactive) c.push('cursor-pointer');
    if (props.invalid) c.push('border-red-500/60');
    else if (props.editing) c.push('border-(--primary)/60 ring-2 ring-(--primary)/15');
    else if (props.selected) c.push('border-(--primary) bg-(--primary)/10');
    else {
        c.push('border-(--border-color)');
        if (props.interactive) c.push('hover:border-(--primary)/50 hover:bg-(--primary)/5');
        if (props.highlighted) c.push('border-(--primary)/50 bg-(--primary)/5');
    }
    if (props.dropTarget) c.push('ring-2 ring-(--primary) bg-(--primary)/10 border-(--primary)/50');
    if (props.dimmed) c.push('opacity-40 grayscale-50');
    return c;
});

</script>
