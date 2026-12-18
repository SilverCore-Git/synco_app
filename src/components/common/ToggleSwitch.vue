<template>
    <!-- Interrupteur des paramètres (même dessin que celui des Modules). Animé seulement si useMotion le permet. -->
    <button
        :id="id"
        type="button"
        role="switch"
        class="toggle-switch"
        :class="{ on: modelValue, 'toggle-switch-anim': animationsEnabled }"
        :aria-checked="modelValue"
        :aria-label="ariaLabel"
        :aria-labelledby="ariaLabelledby"
        :disabled="disabled"
        @click="emit('update:modelValue', !modelValue)"
    />
</template>

<script setup lang="ts">
import useMotion from '@/composables/useMotion';

defineProps<{
    modelValue: boolean;
    id?: string;
    ariaLabel?: string;
    ariaLabelledby?: string;
    disabled?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const { animationsEnabled } = useMotion();
</script>

<style scoped>
.toggle-switch {
    position: relative;
    width: 2.75rem;
    height: 1.5rem;
    flex-shrink: 0;
    border-radius: 999px;
    border: 1px solid var(--border-color);
    background: rgba(0, 0, 0, 0.2);
    cursor: pointer;
}
.toggle-switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 1.125rem;
    height: 1.125rem;
    border-radius: 50%;
    background: #fff;
}
.toggle-switch-anim,
.toggle-switch-anim::after { transition: background-color 0.15s, border-color 0.15s, transform 0.15s; }
.toggle-switch.on {
    background: var(--primary);
    border-color: var(--primary);
}
.toggle-switch.on::after { transform: translateX(1.25rem); }
.toggle-switch:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}
.toggle-switch:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
