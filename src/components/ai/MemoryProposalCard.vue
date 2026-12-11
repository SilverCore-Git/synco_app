<template>
    <section class="rounded-2xl border border-(--border-color) bg-(--bg2) overflow-hidden" aria-labelledby="memprop-title">

        <header class="flex items-center gap-3 px-4 pt-3.5 pb-2">
            <div class="w-8 h-8 rounded-xl bg-(--primary)/15 text-(--primary) flex items-center justify-center shrink-0">
                <i class="bi bi-journal-bookmark text-base" aria-hidden="true"></i>
            </div>
            <h4 id="memprop-title" class="flex-1 min-w-0 font-bold text-sm text-(--text) truncate">
                {{ state === 'saved' ? 'Retenu' : state === 'dismissed' ? 'Proposition ignorée' : 'Retenir ceci ?' }}
            </h4>
        </header>

        <div v-if="!proposal" class="px-4 pb-4 text-xs text-(--text2)">Proposition illisible : rien n'a été retenu.</div>

        <template v-else-if="state === 'saved'">
            <p class="px-4 text-sm text-(--text) leading-relaxed break-words whitespace-pre-wrap">{{ editText }}</p>
            <p class="px-4 pt-2 pb-4 text-xs text-(--text2) leading-relaxed">
                <i class="bi bi-check-circle-fill text-(--primary) mr-1" aria-hidden="true"></i>Gardé, chiffré par votre appareil. Retrouvez-le, modifiez-le ou effacez-le dans Réglages IA, Mémoire.
            </p>
        </template>

        <template v-else-if="state === 'dismissed'">
            <p class="px-4 pb-4 text-xs text-(--text2) leading-relaxed">Rien n'a été retenu.</p>
        </template>

        <template v-else>
            <div class="px-4 pb-4 space-y-3">
                <p class="text-xs text-(--text2) leading-relaxed">Synco AI propose de garder ce texte pour vos prochaines conversations. Il sera enregistré tel qu'il est écrit ci-dessous : vous pouvez le modifier.</p>

                <template v-if="closedReason">
                    <p class="text-sm text-(--text) leading-relaxed break-words whitespace-pre-wrap">{{ editText }}</p>
                    <p class="text-xs text-amber-500 leading-relaxed" role="status"><i class="bi bi-lock-fill mr-1" aria-hidden="true"></i>{{ closedReason }}</p>
                </template>

                <template v-else>
                    <label for="memprop-text" class="sr-only">Texte à retenir</label>
                    <textarea id="memprop-text" v-model="editText" rows="3" maxlength="500" class="field resize-y" :disabled="busy"></textarea>
                    <div class="flex items-center gap-3 flex-wrap">
                        <label for="memprop-cat" class="sr-only">Catégorie</label>
                        <select id="memprop-cat" v-model="category" class="field !w-auto" :disabled="busy">
                            <option value="">Sans catégorie</option>
                            <option v-for="(label, id) in CATEGORY_LABEL" :key="id" :value="id">{{ label }}</option>
                        </select>
                        <span class="text-[11px] text-(--text2) tabular-nums">{{ editText.length }} / 500</span>
                    </div>
                    <p v-if="error" class="text-xs text-red-400" role="alert">{{ error }}</p>
                    <div class="flex items-center gap-2 justify-end">
                        <button type="button" class="default px-4 py-2 rounded-xl text-sm" :disabled="busy" @click="dismiss">Pas maintenant</button>
                        <button type="button" class="primary px-5 py-2 rounded-xl text-sm font-medium" :disabled="busy || !editText.trim()" @click="accept">
                            <i class="bi bi-bookmark-plus mr-1.5" aria-hidden="true"></i>Retenir
                        </button>
                    </div>
                </template>
            </div>
        </template>

    </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { openedOrg } from '@/assets/var';
import { activeSessionId } from '@/services/AIService';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { defaultMemoryDeps } from '@/services/aiMemory/memoryDefaults';
import { acceptProposal, dismissProposal, parseProposal, readDecision } from '@/services/aiMemory/memoryProposal';
import { isMemoryEnabled } from '@/services/aiMemory/memoryService';
import { CATEGORY_LABEL, memoryErrorText } from '@/services/aiMemory/memoryView';
import { errorCodeOf } from '@/services/aiMemory/useOrgMemory';
import type { MemoryCategory } from '@/services/aiMemory/memoryCrypto';

const props = defineProps<{ toolCallId: string; args: unknown }>();

const deps = defaultMemoryDeps();
const proposal = computed(() => parseProposal(props.args));
const editText = ref(proposal.value?.text ?? '');
const category = ref<'' | MemoryCategory>(proposal.value?.category ?? '');
const state = ref<'pending' | 'saved' | 'dismissed'>('pending');
const busy = ref(false);
const error = ref('');
const closedReason = ref('');

const orgId = () => openedOrg.value?.id;
// La conversation d'origine au moment de l'affichage ; la décision est mémorisée par (conversation, appel).
const sessionId = () => activeSessionId.value;

onMounted(async () => {
    const org = orgId();
    if (!org || !proposal.value) return;
    const d = await readDecision(deps, org, sessionId(), props.toolCallId);
    if (d) {
        state.value = d.state;
        return;
    }
    try {
        const allowed = (await fetchMyFeatures(deps.api, org)).some(f => f.feature === 'agent_memory' && f.allowed);
        if (!allowed) closedReason.value = "Votre organisation n'a pas activé la mémoire de l'agent : rien ne peut être retenu.";
        else if (!(await isMemoryEnabled(deps, org))) closedReason.value = "« Utiliser ma mémoire » est éteint dans Réglages IA, Mémoire : rien n'est retenu.";
    } catch { /* la politique sera refusée par l'API au clic, avec son message */ }
});

const accept = async () => {
    const org = orgId();
    if (!org || busy.value) return;
    busy.value = true;
    error.value = '';
    try {
        await acceptProposal(deps, org, sessionId(), props.toolCallId, { text: editText.value, ...(category.value && { category: category.value }) });
        state.value = 'saved';
    } catch (e) {
        error.value = memoryErrorText(errorCodeOf(e));
    } finally {
        busy.value = false;
    }
};

const dismiss = async () => {
    const org = orgId();
    if (org) await dismissProposal(deps, org, sessionId(), props.toolCallId);
    state.value = 'dismissed';
};
</script>

<style scoped>
.field { width: 100%; background: var(--bg); border: 1px solid var(--border-color); padding: 0.65rem 0.9rem; font-size: 0.875rem; border-radius: 0.75rem; color: var(--text); }
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
</style>
