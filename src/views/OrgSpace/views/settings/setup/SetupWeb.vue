<template>
    <!-- « L'agent peut-il chercher sur internet ? » : qui (la règle Accès web), puis par quel service et sa clé. -->
    <div class="flex flex-col gap-2" role="radiogroup" aria-label="Accès web de l’agent">
        <SetupOptionRow v-for="o in options" :key="o.value" :option="o" :name="'setup-web'" :checked="model.mode === o.value" :current="current === o.value"
            @select="model = { ...model, mode: o.value }" />
    </div>
    <Transition name="sw-reveal" :css="animationsEnabled">
    <div v-if="model.mode !== 'none'" class="mt-4 space-y-3">
        <div class="flex flex-wrap items-center gap-3">
            <span class="text-[13px] text-(--text2)">Service de recherche</span>
            <SelectMenu :model-value="model.provider ?? ''" :options="serviceOptions" aria-label="Service de recherche"
                @update:model-value="v => model = { ...model, provider: (v || null) as OrgWebSearchProvider | null, apiKey: '' }" />
        </div>
        <p v-if="storedKey" class="text-[13px] text-(--text2)"><i class="bi bi-key mr-1" />La clé déjà enregistrée sera utilisée.</p>
        <ProviderKeyConnect v-else-if="meta" :model-value="model.apiKey" :org-id="ctx.org.id" :page="meta.keyPage" :tester="test" placeholder="Collez votre clé"
            @update:model-value="v => model = { ...model, apiKey: v }" />
    </div>
    </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import useMotion from '@/composables/useMotion';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { ORG_WEB_SEARCH_META, ORG_WEB_SEARCH_PROVIDERS, testWebSearchKey, type OrgWebSearchProvider } from '@/services/orgWebSearch';
import SetupOptionRow from './SetupOptionRow.vue';
import type { SetupContext, SetupOption, WebAnswer } from './setupModel';

const props = defineProps<{ ctx: SetupContext; current: string | null }>();
const model = defineModel<WebAnswer>({ required: true });
const { animationsEnabled } = useMotion();

const listPolicy = computed(() => props.ctx.policies.find(p => p.feature === 'web_access'));
const options = computed<SetupOption[]>(() => [
    { value: 'none', label: 'Non', desc: 'L’agent ne cherche jamais sur internet.', recommended: true },
    { value: 'all', label: 'Oui, pour tout le monde', desc: 'Chacun l’active pour lui, après un avertissement.' },
    ...(listPolicy.value?.mode === 'list' ? [{ value: 'list', label: 'Garder la liste actuelle', desc: `${listPolicy.value.memberCount.toLocaleString('fr-FR')} personnes ; elle se règle sur sa page.` }] : []),
]);
const serviceOptions = [{ value: '', label: 'Choisir un service' }, ...ORG_WEB_SEARCH_PROVIDERS.map(id => ({ value: id as string, label: ORG_WEB_SEARCH_META[id].name, hint: ORG_WEB_SEARCH_META[id].desc }))];
const meta = computed(() => (model.value.provider ? ORG_WEB_SEARCH_META[model.value.provider] : null));
const storedKey = computed(() => !!model.value.provider && props.ctx.web?.provider === model.value.provider && props.ctx.web.hasApiKey);
const test = (apiKey: string) => testWebSearchKey(runtimeDeps().api, props.ctx.org.id, model.value.provider!, apiKey || undefined);
</script>

<style scoped>
/* Le service et sa clé s'ouvrent quand l'accès web est permis. */
.sw-reveal-enter-active { transition: opacity 200ms ease-out, transform 240ms cubic-bezier(0.22, 1, 0.36, 1); }
.sw-reveal-leave-active { transition: opacity 120ms ease-out; }
.sw-reveal-enter-from { opacity: 0; transform: translateY(-6px); }
.sw-reveal-leave-to { opacity: 0; }
</style>
