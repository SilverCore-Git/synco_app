<template>
    <Teleport to="body">
        <div class="sig-backdrop fixed inset-0 z-[3000] flex items-center justify-center p-4" @pointerdown.self="!busy && emit('cancel')">
            <form
                class="sig-dialog w-full max-w-lg flex flex-col gap-4 p-5"
                role="dialog"
                aria-modal="true"
                aria-labelledby="sig-dialog-title"
                @submit.prevent="submit"
                @keydown.esc.prevent="!busy && emit('cancel')"
            >
                <div>
                    <h2 id="sig-dialog-title" class="text-base font-semibold text-(--text)">{{ title }}</h2>
                    <p class="mt-1 text-sm text-(--text2)">
                        <template v-if="zoneCount > 1">Votre signature sera apposée dans les {{ zoneCount }} zones prévues.</template>
                        <template v-else>Votre signature sera apposée dans la zone prévue.</template>
                        Elle est scellée et horodatée : toute modification ultérieure du document sera détectée.
                    </p>
                </div>

                <label class="flex flex-col gap-1.5 text-sm">
                    <span class="text-(--text2)">Nom et prénom</span>
                    <input
                        ref="nameInput"
                        v-model="name"
                        type="text"
                        autocomplete="name"
                        maxlength="120"
                        :readonly="nameLocked"
                        class="sig-input h-10 px-3 rounded-lg text-(--text)"
                        :class="{ 'opacity-70': nameLocked }"
                        required
                    />
                </label>

                <SignaturePad ref="pad" @change="(e) => (padEmpty = e)" />

                <label class="flex items-start gap-2.5 text-sm text-(--text) cursor-pointer">
                    <input v-model="consent" type="checkbox" class="mt-0.5 accent-(--primary)" />
                    <span>J'ai lu le document et je le signe électroniquement. Je reconnais que cette signature m'engage.</span>
                </label>

                <p v-if="error" class="text-sm text-red-500" role="alert">{{ error }}</p>

                <div class="flex justify-end gap-2">
                    <button type="button" class="sig-btn sig-btn-ghost" :disabled="busy" @click="emit('cancel')">Annuler</button>
                    <button type="submit" class="sig-btn sig-btn-primary" :disabled="!canSubmit">
                        <span v-if="busy" class="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                        {{ busy ? 'Signature…' : 'Signer' }}
                    </button>
                </div>
            </form>
        </div>
    </Teleport>
</template>

<script setup lang="ts">
/**
 * Dialogue de signature, commun à l'app (signature directe : nom du compte, non modifiable) et à
 * share.synco.one (signataire externe : nom saisi). Rend le nom et le dessin en PNG.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import SignaturePad from './SignaturePad.vue';

const props = defineProps<{
    title: string;
    zoneCount: number;
    defaultName?: string;
    /** Signataire Synco : le nom est celui du compte. */
    nameLocked?: boolean;
    busy: boolean;
    error?: string | null;
}>();

const emit = defineEmits<{
    submit: [payload: { name: string; png: Uint8Array }];
    cancel: [];
}>();

const name = ref(props.defaultName ?? '');
const consent = ref(false);
const padEmpty = ref(true);
const pad = ref<InstanceType<typeof SignaturePad> | null>(null);
const nameInput = ref<HTMLInputElement | null>(null);

const trimmedName = computed(() => name.value.trim().replace(/\s+/g, ' '));
const canSubmit = computed(() => !props.busy && consent.value && !padEmpty.value && trimmedName.value.length >= 2);

async function submit(): Promise<void> {
    if (!canSubmit.value) return;
    const png = await pad.value?.toPng();
    if (png) emit('submit', { name: trimmedName.value, png });
}

onMounted(() => { if (!props.nameLocked && !name.value) void nextTick(() => nameInput.value?.focus()); });
</script>

<style scoped>
.sig-backdrop { background: rgb(0 0 0 / 0.55); }
.sig-dialog {
    background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--text) 10%, transparent);
    border-radius: 1rem;
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.4);
}
.sig-input {
    background: color-mix(in srgb, var(--text) 4%, transparent);
    border: 1px solid color-mix(in srgb, var(--text) 12%, transparent);
}
.sig-input:focus { outline: none; border-color: color-mix(in srgb, var(--primary) 60%, transparent); }
.sig-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: 2.5rem;
    padding: 0 1rem;
    border-radius: 0.6rem;
    font-size: 0.875rem;
    font-weight: 600;
    transition: background-color 0.15s, opacity 0.15s;
}
.sig-btn:disabled { opacity: 0.45; pointer-events: none; }
.sig-btn-ghost { color: var(--text2); }
.sig-btn-ghost:hover { background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }
.sig-btn-primary { background: var(--primary); color: #ffffff; }
.sig-btn-primary:hover { background: color-mix(in srgb, var(--primary) 88%, #000000); }
</style>
