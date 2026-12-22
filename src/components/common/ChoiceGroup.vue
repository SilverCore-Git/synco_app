<template>
    <!-- Choix exclusif en boutons radio, avec le fond glissant de l'ancien choix « Texte / Vocal » des salons.
         Flèches gauche/droite pour changer au clavier. -->
    <div
        role="radiogroup"
        :aria-label="ariaLabel"
        class="relative grid p-1 bg-(--bg2)/20 rounded-xl border border-(--border-color)"
        :style="{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }"
        @keydown.left.prevent="step(-1)"
        @keydown.right.prevent="step(1)"
    >
        <div
            v-if="selectedIndex >= 0"
            class="absolute top-1 bottom-1 left-1 bg-(--text)/10 rounded-lg shadow-sm transition-transform duration-300 ease-out pointer-events-none"
            :style="{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${selectedIndex * 100}%)` }"
            aria-hidden="true"
        />
        <button
            v-for="(o, i) in options"
            :key="String(o.value)"
            :ref="(el) => { buttons[i] = el as HTMLButtonElement | null; }"
            type="button"
            role="radio"
            :aria-checked="o.value === modelValue"
            :tabindex="o.value === modelValue || (selectedIndex < 0 && i === 0) ? 0 : -1"
            :disabled="disabled || o.disabled"
            :title="o.disabled ? o.disabledReason : undefined"
            class="relative z-10 flex items-center justify-center gap-2 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            :class="[
                size === 'lg' ? 'py-3 text-base font-semibold' : 'py-2 text-sm font-medium',
                o.value === modelValue ? 'text-(--text)' : 'text-(--text)/40 hover:text-(--text)/60'
            ]"
            @click="pick(o.value)"
        >
            <i v-if="o.icon" :class="['bi', o.icon]" aria-hidden="true" />
            <span class="truncate">{{ o.label }}</span>
        </button>
    </div>
</template>

<script lang="ts">
export interface ChoiceOption<V> {
    value: V;
    label: string;
    /** Classe Bootstrap Icons, ex. `bi-hash`. */
    icon?: string;
    disabled?: boolean;
    /** Infobulle native expliquant pourquoi le choix est indisponible. */
    disabledReason?: string;
}
</script>

<script setup lang="ts" generic="T extends string | number | boolean">

import { computed, nextTick, ref } from 'vue';

const props = withDefaults(defineProps<{
    modelValue: T;
    options: ChoiceOption<T>[];
    ariaLabel?: string;
    size?: 'md' | 'lg';
    disabled?: boolean;
}>(), { size: 'md' });

const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const buttons = ref<(HTMLButtonElement | null)[]>([]);
const selectedIndex = computed(() => props.options.findIndex(o => o.value === props.modelValue));

const pick = (v: T) => emit('update:modelValue', v);

const step = async (d: number) => {
    const n = props.options.length;
    for (let k = 1; k <= n; k++) {
        const i = (Math.max(selectedIndex.value, 0) + d * k + n * k) % n;
        const o = props.options[i];
        if (o && !o.disabled) {
            pick(o.value);
            await nextTick();
            buttons.value[i]?.focus();
            return;
        }
    }
};

</script>
