<template>
    <div class="space-y-4">
        <div class="space-y-1">
            <p class="text-sm font-semibold text-(--text)">Service de recherche</p>
            <p class="text-xs text-(--text2) leading-relaxed">
                Par défaut, Synco AI cherche avec le service de Synco. Vous pouvez brancher votre propre compte chez l'un des
                services ci-dessous : les recherches partent alors chez lui, avec votre clé, et vous sont facturées par lui.
            </p>
        </div>

        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Service de recherche">
            <label v-for="opt in options" :key="opt.id ?? 'synco'"
                class="relative flex items-center gap-2 px-4 py-2 rounded-full border text-sm cursor-pointer transition-colors"
                :class="form.provider === opt.id ? 'border-(--primary) bg-(--primary)/10 text-(--primary)' : 'border-(--border-color) text-(--text2)'">
                <input type="radio" class="sr-only" name="webSearchProvider" :checked="form.provider === opt.id" @change="select(opt.id)" />
                <i class="bi" :class="form.provider === opt.id ? 'bi-check-circle-fill' : 'bi-circle'"></i>{{ opt.name }}
            </label>
        </div>

        <p v-if="runtimeActive" class="text-xs text-(--text2) leading-relaxed">
            <i class="bi bi-info-circle mr-1"></i>Votre organisation a un runtime actif : les recherches passent par lui seul. Ce choix
            s'appliquera si le runtime est retiré.
        </p>

        <template v-if="meta">
            <p class="text-xs text-(--text2) leading-relaxed">{{ meta.desc }}</p>
            <ProviderKeyConnect v-model="form.apiKey" :org-id="orgId" :page="meta.keyPage" :tester="test" :stored-key="storedKey"
                :placeholder="storedKey ? '•••••••••••• (clé configurée, collez pour remplacer)' : 'Collez votre clé'" />
        </template>
        <p v-else-if="hadOwnService" class="text-xs text-(--text2) leading-relaxed">
            En revenant au service de Synco, les clés enregistrées pour la recherche web seront supprimées.
        </p>
    </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import {
    ORG_WEB_SEARCH_META, ORG_WEB_SEARCH_PROVIDERS, testWebSearchKey, type OrgWebSearchConfig, type OrgWebSearchProvider,
} from '@/services/orgWebSearch';

export interface WebSearchForm {
    /** `null` : service de Synco. */
    provider: OrgWebSearchProvider | null;
    apiKey: string;
}

const props = defineProps<{
    form: WebSearchForm;
    /** Réglage enregistré (pour savoir si une clé existe déjà pour le service choisi). */
    stored: OrgWebSearchConfig | null;
    orgId: string;
    runtimeActive: boolean;
}>();

const options: Array<{ id: OrgWebSearchProvider | null; name: string }> = [
    { id: null, name: 'Service de Synco' },
    ...ORG_WEB_SEARCH_PROVIDERS.map(id => ({ id, name: ORG_WEB_SEARCH_META[id].name })),
];

const meta = computed(() => (props.form.provider ? ORG_WEB_SEARCH_META[props.form.provider] : null));
// Le serveur garde une clé par service, mais n'indique que celle du service enregistré.
const storedKey = computed(() => !!props.stored?.hasApiKey && props.stored.provider === props.form.provider);
const hadOwnService = computed(() => !!props.stored);

const select = (id: OrgWebSearchProvider | null) => {
    props.form.provider = id;
    props.form.apiKey = '';
};

const test = (apiKey: string) => testWebSearchKey(runtimeDeps().api, props.orgId, props.form.provider!, apiKey || undefined);
</script>
