<template>
    <Teleport to="body">
        <div class="sig-backdrop fixed inset-0 z-[3000] flex items-end sm:items-center justify-center sm:p-4" @pointerdown.self="!busy && emit('cancel')">
            <form
                class="sig-dialog w-full sm:max-w-[30rem] max-h-[100dvh] overflow-y-auto flex flex-col"
                role="dialog"
                aria-modal="true"
                aria-labelledby="sig-dialog-title"
                @submit.prevent="submit"
                @keydown.esc.prevent="!busy && emit('cancel')"
            >
                <header class="flex items-start gap-3 px-5 sm:px-6 pt-5 pb-4">
                    <div class="sig-badge shrink-0 w-10 h-10 rounded-xl flex items-center justify-center" aria-hidden="true">
                        <i class="bi bi-pen text-lg" />
                    </div>
                    <div class="min-w-0 flex-1">
                        <h2 id="sig-dialog-title" class="text-base font-semibold leading-tight text-(--text)">{{ title }}</h2>
                        <p class="mt-1 text-[13px] leading-snug text-(--text2)">
                            <template v-if="zoneCount > 1">Votre signature sera apposée dans les {{ zoneCount }} zones prévues.</template>
                            <template v-else>Votre signature sera apposée dans la zone prévue.</template>
                        </p>
                    </div>
                    <button type="button" class="sig-icon-btn shrink-0" aria-label="Fermer" :disabled="busy" @click="emit('cancel')">
                        <i class="bi bi-x-lg" aria-hidden="true" />
                    </button>
                </header>

                <div class="flex flex-col gap-4 px-5 sm:px-6 pb-5">
                    <label class="flex flex-col gap-1.5">
                        <span class="sig-label">Nom et prénom</span>
                        <div class="relative">
                            <input
                                ref="nameInput"
                                v-model="name"
                                type="text"
                                autocomplete="name"
                                maxlength="120"
                                placeholder="Marie Dupont"
                                :readonly="nameLocked"
                                class="sig-input w-full h-11 px-3.5 rounded-xl text-[15px] text-(--text)"
                                :class="{ 'sig-input-locked pr-10': nameLocked }"
                                required
                            />
                            <i v-if="nameLocked" class="bi bi-lock absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-(--text2)" title="Nom de votre compte" aria-hidden="true" />
                        </div>
                    </label>

                    <div class="flex flex-col gap-1.5">
                        <div class="flex items-center justify-between">
                            <span class="sig-label">Signature</span>
                            <button v-if="!padEmpty" type="button" class="sig-link" :disabled="busy" @click="pad?.clear()">
                                <i class="bi bi-arrow-counterclockwise" aria-hidden="true" />Recommencer
                            </button>
                        </div>
                        <SignaturePad ref="pad" @change="(e) => (padEmpty = e)" />
                    </div>

                    <label class="sig-consent flex items-start gap-3 p-3 rounded-xl cursor-pointer" :class="{ 'sig-consent-on': consent }">
                        <input v-model="consent" type="checkbox" class="sig-check shrink-0 mt-px" />
                        <span class="text-[13px] leading-snug text-(--text)">
                            J'ai lu le document et je le signe électroniquement. Cette signature m'engage.
                        </span>
                    </label>

                    <p v-if="error" class="sig-error flex items-start gap-2 p-3 rounded-xl text-[13px] leading-snug" role="alert">
                        <i class="bi bi-exclamation-triangle shrink-0 mt-px" aria-hidden="true" />{{ error }}
                    </p>
                </div>

                <footer class="sig-footer flex flex-col-reverse sm:flex-row sm:items-center gap-3 px-5 sm:px-6 py-4">
                    <p class="flex-1 flex items-center gap-1.5 text-xs text-(--text2) max-sm:justify-center">
                        <i class="bi bi-shield-check text-(--primary)" aria-hidden="true" />Scellée et horodatée
                    </p>
                    <div class="flex gap-2">
                        <button type="button" class="sig-btn sig-btn-ghost max-sm:flex-1" :disabled="busy" @click="emit('cancel')">Annuler</button>
                        <button type="submit" class="sig-btn sig-btn-primary max-sm:flex-1" :disabled="!canSubmit">
                            <span v-if="busy" class="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                            <i v-else class="bi bi-pen" aria-hidden="true" />
                            {{ busy ? 'Signature en cours…' : 'Signer' }}
                        </button>
                    </div>
                </footer>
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
/* Surface : carte de la page share (--card), fond de l'app sinon ; bordures selon le thème. */
.sig-dialog {
    --sig-surface: var(--card, var(--bg));
    --sig-line: var(--border, var(--border-color, color-mix(in srgb, var(--text) 12%, transparent)));
    background: var(--sig-surface);
    border: 1px solid var(--sig-line);
    border-radius: 1.25rem 1.25rem 0 0;
    box-shadow: 0 24px 64px -16px rgb(0 0 0 / 0.45);
    animation: sig-in 0.18s ease-out;
}
@media (min-width: 640px) {
    .sig-dialog { border-radius: 1.25rem; }
}
@keyframes sig-in {
    from { opacity: 0; transform: translateY(12px) scale(0.985); }
    to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
    .sig-dialog { animation: none; }
}
.sig-backdrop {
    background: rgb(10 12 14 / 0.55);
    backdrop-filter: blur(3px);
}
.sig-badge {
    color: var(--primary);
    background: color-mix(in srgb, var(--primary) 13%, transparent);
}
.sig-icon-btn {
    width: 2rem;
    height: 2rem;
    margin: -0.25rem -0.5rem 0 0;
    border-radius: 0.5rem;
    color: var(--text2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color 0.15s, color 0.15s;
}
.sig-icon-btn:hover { background: color-mix(in srgb, var(--text) 7%, transparent); color: var(--text); }
.sig-label {
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--text2);
}
.sig-input {
    background: color-mix(in srgb, var(--text) 3%, var(--sig-surface));
    border: 1px solid var(--sig-line);
    transition: border-color 0.15s, box-shadow 0.15s;
}
.sig-input::placeholder { color: color-mix(in srgb, var(--text2) 55%, transparent); }
.sig-input:focus {
    outline: none;
    border-color: var(--primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent);
}
.sig-input-locked { color: var(--text2); cursor: default; }
.sig-input-locked:focus { border-color: var(--sig-line); box-shadow: none; }
.sig-link {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--primary);
}
.sig-link:hover { text-decoration: underline; }
.sig-consent {
    border: 1px solid var(--sig-line);
    transition: border-color 0.15s, background-color 0.15s;
}
.sig-consent:hover { border-color: color-mix(in srgb, var(--primary) 45%, var(--sig-line)); }
.sig-consent-on {
    border-color: color-mix(in srgb, var(--primary) 55%, transparent);
    background: color-mix(in srgb, var(--primary) 7%, transparent);
}
.sig-check {
    width: 1.05rem;
    height: 1.05rem;
    accent-color: var(--primary);
    cursor: pointer;
}
.sig-error {
    color: #c4342d;
    background: rgb(229 72 77 / 0.1);
}
.sig-footer {
    border-top: 1px solid var(--sig-line);
    background: color-mix(in srgb, var(--text) 2%, var(--sig-surface));
    border-radius: 0 0 1.25rem 1.25rem;
}
.sig-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    height: 2.5rem;
    padding: 0 1.1rem;
    border-radius: 0.75rem;
    font-size: 0.875rem;
    font-weight: 600;
    white-space: nowrap;
    transition: background-color 0.15s, opacity 0.15s, transform 0.1s;
}
.sig-btn:active { transform: scale(0.98); }
.sig-btn:focus-visible, .sig-icon-btn:focus-visible, .sig-link:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.sig-btn:disabled, .sig-icon-btn:disabled, .sig-link:disabled { opacity: 0.4; pointer-events: none; }
.sig-btn-ghost { color: var(--text); background: color-mix(in srgb, var(--text) 6%, transparent); }
.sig-btn-ghost:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
.sig-btn-primary { background: var(--primary); color: #ffffff; min-width: 7.5rem; }
.sig-btn-primary:hover { background: color-mix(in srgb, var(--primary) 88%, #000000); }
</style>
