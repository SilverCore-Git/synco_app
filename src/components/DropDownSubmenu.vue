<template>
    <!-- Sous-menu d'un DropDown : s'ouvre au survol, au clic ou au clavier, du côté où il y a la place. -->
    <div ref="root" class="relative" @mouseenter="open = true" @mouseleave="open = false">
        <button
            type="button"
            class="dropdown-item-annimate dropdown-item-style gap-2 w-full"
            :class="{ 'bg-(--text)/5': open }"
            aria-haspopup="menu"
            :aria-expanded="open"
            @click.stop="open = !open"
            @keydown.right.prevent="openAndFocus"
            @keydown.left.prevent="open = false"
        >
            <i v-if="icon" class="bi" :class="icon" />{{ label }}
            <i class="bi bi-chevron-right ml-auto pl-4 text-xs text-(--text2)" aria-hidden="true" />
        </button>
        <div
            v-if="open"
            ref="panel"
            role="menu"
            class="absolute top-0 min-w-48 w-max max-w-72 p-1.5 rounded-xl border border-(--border-color) bg-(--bg) shadow-xl ring-1 ring-(--text)/5"
            :class="side === 'left' ? 'right-full mr-1.5' : 'left-full ml-1.5'"
            @keydown.left.prevent="closeAndFocus"
            @keydown.esc.stop.prevent="closeAndFocus"
        >
            <!-- Pont invisible : la souris passe du bouton au sous-menu sans le refermer. -->
            <span class="absolute inset-y-0 w-2" :class="side === 'left' ? '-right-2' : '-left-2'" aria-hidden="true" />
            <slot />
        </div>
    </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';

defineProps<{ label: string; icon?: string }>();

const root = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const open = ref(false);
/** À gauche si le sous-menu ne tient pas à droite du menu (menu ouvert près du bord droit). */
const side = ref<'left' | 'right'>('left');

watch(open, (isOpen) => {
    if (!isOpen || !root.value) return;
    const r = root.value.getBoundingClientRect();
    side.value = window.innerWidth - r.right > 240 ? 'right' : 'left';
});

async function openAndFocus() {
    open.value = true;
    await nextTick();
    panel.value?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
}

function closeAndFocus() {
    open.value = false;
    root.value?.querySelector<HTMLElement>('button')?.focus();
}
</script>
