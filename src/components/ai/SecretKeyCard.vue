<template>
    <div class="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-4" @mousedown.self="onClose">
        <form
            class="w-full max-w-md rounded-2xl bg-(--bg2) text-(--text) shadow-2xl"
            role="dialog" aria-modal="true" :aria-labelledby="titleId" autocomplete="off"
            @submit.prevent="submit"
        >
            <div class="px-5 pt-5">
                <div class="flex items-start gap-3">
                    <div class="h-11 w-11 shrink-0 rounded-xl flex items-center justify-center text-xl" :class="pasted ? 'bg-red-500/15 text-red-500' : 'bg-(--primary)/15 text-(--primary)'">
                        <i :class="pasted ? 'bi bi-shield-x' : 'bi bi-key-fill'" />
                    </div>
                    <div class="min-w-0 flex-1">
                        <h2 :id="titleId" class="text-lg font-bold leading-snug">{{ pasted ? 'Message non envoyé' : title }}</h2>
                        <p class="mt-0.5 text-sm text-(--text2)">{{ pasted ? 'Il contenait ce qui ressemble à une clé d’API.' : detail }}</p>
                    </div>
                </div>

                <p v-if="pasted" class="mt-4 rounded-xl bg-red-500/10 px-3.5 py-3 text-sm leading-relaxed">
                    La clé a été retirée de votre message. Une clé ne passe jamais par la conversation : Synco AI et son fournisseur la verraient.
                    <span v-if="targets.length"> Saisissez-la plutôt ici, elle part directement à Synco.</span>
                </p>
            </div>

            <div class="px-5 pt-4">
                <template v-if="pasted">
                    <p v-if="loadingTargets" class="text-sm text-(--text2)" aria-busy="true">Recherche des fournisseurs que vous pouvez régler…</p>
                    <p v-else-if="!targets.length" class="text-sm text-(--text2)">Aucun fournisseur dont vous pouvez régler la clé dans cette organisation.</p>
                    <fieldset v-else>
                        <legend class="text-sm font-semibold">Pour quel fournisseur ?</legend>
                        <div class="mt-2 flex flex-wrap gap-2">
                            <label
                                v-for="t in targets" :key="t.id"
                                class="flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors"
                                :class="target === t.id ? 'bg-(--primary) text-white' : 'bg-(--text)/7 hover:bg-(--text)/12'"
                            >
                                <input v-model="target" type="radio" class="sr-only" name="secret-target" :value="t.id" />
                                <i :class="['bi', t.icon]" /> {{ t.label }}
                            </label>
                        </div>
                    </fieldset>
                </template>

                <template v-if="!pasted || targets.length">
                    <label :for="inputId" class="mt-4 block text-sm font-semibold first:mt-0">Clé d’API</label>
                    <input
                        :id="inputId" ref="input" v-model="key"
                        type="password" name="synco-secret-key" inputmode="text"
                        autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" data-lpignore="true" data-1p-ignore
                        class="mt-1.5 w-full rounded-xl bg-(--bg) px-3.5 py-2.5 font-medium tracking-wide outline-none ring-2 ring-transparent focus:ring-(--primary)"
                        :disabled="busy || (pasted && !target)"
                        :aria-describedby="hintId"
                    />
                    <p :id="hintId" class="mt-1.5 text-xs text-(--text2)">Jamais affichée, jamais gardée dans l’app, jamais montrée à Synco AI.</p>
                </template>

                <p v-if="error" class="mt-3 text-sm text-red-500" role="alert">{{ error }}</p>
                <p v-if="saved" class="mt-3 text-sm text-emerald-600" role="status"><i class="bi bi-check2-circle" /> Clé enregistrée.</p>
            </div>

            <div class="mt-5 flex items-center justify-end gap-2 rounded-b-2xl bg-(--text)/4 px-5 py-3.5">
                <button type="button" class="rounded-lg px-3.5 py-2 text-sm font-semibold hover:bg-(--text)/8 active:scale-[0.98] transition" @click="onClose">
                    {{ saved || (pasted && !targets.length) ? 'Fermer' : 'Annuler' }}
                </button>
                <button
                    v-if="!saved && (!pasted || targets.length)"
                    type="submit"
                    class="rounded-lg bg-(--primary) px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-40 active:scale-[0.98] transition"
                    :disabled="busy || !key.trim() || (pasted && !target)"
                >
                    <i class="bi bi-lock-fill" /> {{ busy ? 'Envoi…' : 'Enregistrer la clé' }}
                </button>
            </div>
        </form>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * Carte de saisie sécurisée d'une clé d'API (15 §13.4, PC148). Champ masqué, sans saisie automatique ni historique ;
 * la clé ne va qu'à l'API (par l'exécutant du plan, ou ici pour une clé collée dans le chat) et la valeur est effacée
 * du composant dès l'envoi ou la fermeture. Montée par `secretKeyHost.ts`.
 */
const props = defineProps<{
    mode: 'request' | 'pasted';
    title?: string;
    detail?: string;
    orgId?: string;
    onSubmit?: (key: string) => void;
    onClose?: () => void;
}>();

interface Target { id: string; label: string; icon: string; apply: (key: string) => Promise<void> }

const uid = Math.random().toString(36).slice(2, 8);
const titleId = `secret-title-${uid}`, inputId = `secret-input-${uid}`, hintId = `secret-hint-${uid}`;
const pasted = computed(() => props.mode === 'pasted');
const key = ref('');
const input = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const error = ref('');
const saved = ref(false);
const targets = ref<Target[]>([]);
const target = ref('');
const loadingTargets = ref(false);

const forget = () => { key.value = ''; if (input.value) input.value.value = ''; };

async function loadTargets(orgId: string): Promise<void> {
    loadingTargets.value = true;
    try {
        const [{ default: sfetch }, { AI_PROVIDERS }, { runtimeDeps }, { listMyPersonalProviders }, apply] = await Promise.all([
            import('@/assets/utils/sfetch'), import('@/services/aiProviders'), import('@/services/aiRuntimeUi'),
            import('@/services/aiPersonalProviders'), import('@/services/aiRuntime/planKinds/orgConfigApply'),
        ]);
        const out: Target[] = [];
        // Droits relus : clé de l'org = ORG_GENERAL et ORG_AI (la route fait foi de toute façon).
        const perms = await sfetch(`/api/orgs/${encodeURIComponent(orgId)}/my-permissions`).then(r => (r.ok ? r.json() : null)).catch(() => null) as { permissions?: Record<string, boolean> } | null;
        if (perms?.permissions?.ORG_GENERAL && perms.permissions.ORG_AI) {
            for (const p of AI_PROVIDERS.filter(m => m.needsKey)) out.push({ id: `org:${p.id}`, label: p.name, icon: p.icon, apply: k => apply.setOrgProviderKey(orgId, p.id, k) });
        }
        const mine = await listMyPersonalProviders(runtimeDeps().api, orgId).catch(() => []);
        for (const p of mine.filter(x => x.state === 'active')) out.push({ id: `me:${p.id}`, label: p.label, icon: 'bi-person-fill', apply: k => apply.setPersonalProviderKey(orgId, p.id, k) });
        targets.value = out;
        if (out.length === 1) target.value = out[0]!.id;
    } finally {
        loadingTargets.value = false;
    }
}

async function submit(): Promise<void> {
    const value = key.value.trim();
    if (!value || busy.value) return;
    forget();
    if (!pasted.value) { props.onSubmit?.(value); return; }
    const t = targets.value.find(x => x.id === target.value);
    if (!t) return;
    busy.value = true;
    error.value = '';
    try {
        await t.apply(value);
        saved.value = true;
    } catch {
        error.value = 'La clé n’a pas été enregistrée. Vérifiez vos droits sur ce fournisseur, puis réessayez.';
    } finally {
        busy.value = false;
    }
}

function onClose(): void {
    forget();
    props.onClose?.();
}

const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
onMounted(async () => {
    window.addEventListener('keydown', onKey);
    if (pasted.value && props.orgId) await loadTargets(props.orgId);
    await nextTick();
    input.value?.focus();
});
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); forget(); });
</script>
