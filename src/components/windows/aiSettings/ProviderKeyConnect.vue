<template>
    <div class="rounded-2xl border border-(--border-color) bg-(--bg2) p-4 sm:p-5 space-y-4">
        <div class="flex items-start gap-3">
            <span class="step" aria-hidden="true"><i class="bi bi-person-badge"></i></span>
            <div class="flex-1 min-w-0 space-y-2">
                <p class="text-sm font-semibold text-(--text)">Créez une clé chez {{ page.label }}</p>
                <p class="text-xs text-(--text2) leading-relaxed">Connectez-vous à votre compte {{ page.label }}, créez une clé API puis copiez-la.</p>
                <a :href="page.url" target="_blank" rel="noopener noreferrer" class="open-page" @click="$emit('opened')">
                    <i class="bi bi-box-arrow-up-right"></i>Ouvrir la page de {{ page.label }}
                    <span class="sr-only"> (nouvel onglet)</span>
                </a>
            </div>
        </div>

        <div class="flex items-start gap-3">
            <span class="step" aria-hidden="true"><i class="bi bi-key-fill"></i></span>
            <div class="flex-1 min-w-0 space-y-2">
                <label class="text-sm font-semibold text-(--text)" :for="inputId">Collez la clé ici</label>
                <div class="relative">
                    <input :id="inputId" :value="modelValue" :type="show ? 'text' : 'password'" autocomplete="off" spellcheck="false"
                        class="field font-mono pr-12" :placeholder="placeholder" @input="onInput" />
                    <button type="button" class="absolute right-3 top-1/2 -translate-y-1/2 text-(--text2) hover:text-(--primary) transition-colors"
                        :aria-label="show ? 'Masquer la clé' : 'Afficher la clé'" @click="show = !show">
                        <i class="bi" :class="show ? 'bi-eye-slash' : 'bi-eye'"></i>
                    </button>
                </div>
                <p class="text-[11px] text-(--text2)"><i class="bi bi-lock-fill mr-1"></i>Chiffrée, jamais montrée aux administrateurs.</p>
            </div>
        </div>

        <div class="flex items-start gap-3">
            <span class="step" aria-hidden="true"><i class="bi bi-patch-check-fill"></i></span>
            <div class="flex-1 min-w-0 space-y-2">
                <div class="flex items-center gap-3 flex-wrap">
                    <button type="button" class="test-btn" :class="testing ? 'loader' : ''"
                        :disabled="!canTest || testing" @click="runTest">
                        <i class="bi bi-patch-check mr-1.5"></i>Tester la clé
                    </button>
                    <p v-if="!modelValue.trim() && !storedKey" class="text-[11px] text-(--text2)">Collez une clé pour pouvoir la tester.</p>
                    <p v-else-if="!modelValue.trim()" class="text-[11px] text-(--text2)">Le test utilise la clé enregistrée.</p>
                </div>
                <p v-if="result" class="result" :class="result.ok ? 'ok' : 'ko'" role="status">
                    <i class="bi" :class="result.ok ? 'bi-check-circle-fill' : 'bi-x-circle-fill'"></i>
                    <span>{{ keyTestMessage(result.code, page.label) }}</span>
                </p>
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref, useId } from 'vue';
import { PROVIDER_KEY_PAGES, type ConnectableKind } from '@/services/aiProviders';
import { keyTestMessage, testProviderKey, type KeyTestResult } from '@/services/aiPersonalProviders';
import { runtimeDeps } from '@/services/aiRuntimeUi';

const props = defineProps<{
    /** Fournisseur IA ; sinon `page` et `tester` décrivent un autre service (recherche web de l'org). */
    kind?: ConnectableKind;
    modelValue: string;
    orgId: string;
    placeholder?: string;
    page?: { label: string; url: string };
    tester?: (apiKey: string) => Promise<KeyTestResult>;
    /** Une clé est déjà enregistrée : le test peut partir sans clé collée (`tester` seulement). */
    storedKey?: boolean;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void; (e: 'opened'): void; (e: 'tested', ok: boolean): void }>();

const inputId = `key-${useId()}`;
const page = computed(() => props.page ?? (props.kind ? PROVIDER_KEY_PAGES[props.kind] : { label: '', url: '' }));
const show = ref(false);
const testing = ref(false);
const result = ref<KeyTestResult | null>(null);
const canTest = computed(() => !!props.orgId && (props.modelValue.trim().length >= 8 || (!!props.tester && !!props.storedKey && !props.modelValue.trim())));

const onInput = (e: Event) => {
    // Une clé modifiée n'a plus de résultat de test ; les espaces autour d'un copier-coller sont retirés.
    result.value = null;
    emit('update:modelValue', (e.target as HTMLInputElement).value.trim());
};

const runTest = async () => {
    if (!canTest.value || testing.value) return;
    testing.value = true;
    try {
        const key = props.modelValue.trim();
        result.value = props.tester
            ? await props.tester(key)
            : await testProviderKey(runtimeDeps().api, props.orgId, props.kind ?? '', key);
        emit('tested', result.value.ok);
    } finally {
        testing.value = false;
    }
};
</script>

<style scoped>
.field {
    width: 100%;
    background: var(--bg);
    border: 1px solid var(--border-color);
    padding: 0.75rem 1rem;
    font-size: 0.875rem;
    border-radius: 0.75rem;
    color: var(--text);
}
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.step {
    width: 1.75rem; height: 1.75rem; flex-shrink: 0; border-radius: 9999px; margin-top: 0.1rem;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 0.8rem; color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.open-page {
    display: inline-flex; align-items: center; gap: 0.5rem; font-size: 0.8125rem; font-weight: 600;
    padding: 0.55rem 0.9rem; border-radius: 0.75rem; color: var(--primary);
    background: color-mix(in srgb, var(--primary) 10%, transparent); transition: background-color .15s;
}
.open-page:hover { background: color-mix(in srgb, var(--primary) 18%, transparent); }
.open-page:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.test-btn {
    display: inline-flex; align-items: center; font-size: 0.8125rem; font-weight: 600; padding: 0.55rem 0.9rem; border-radius: 0.75rem;
    color: var(--text); background: var(--bg); border: 1px solid var(--border-color); transition: border-color .15s;
}
.test-btn:hover:not(:disabled) { border-color: var(--primary); }
.test-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.test-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.result { display: flex; align-items: flex-start; gap: 0.5rem; font-size: 0.75rem; line-height: 1.5; }
.result.ok { color: #22c55e; }
.result.ko { color: #f87171; }
.result i { margin-top: 0.1rem; }
</style>
