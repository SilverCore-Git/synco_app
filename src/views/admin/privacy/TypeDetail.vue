<template>
    <div class="space-y-4">
        <PrivacyPanel :title="entry.label" icon="bi-card-list">
            <dl class="space-y-3 px-5 pb-5 text-sm">
                <div><dt class="text-(--text2)">À quoi ça sert</dt><dd class="mt-0.5">{{ entry.purpose }}</dd></div>
                <div>
                    <dt class="text-(--text2)">Base légale</dt>
                    <dd class="mt-0.5 flex flex-wrap items-center gap-2">{{ LEGAL_BASIS_LABEL[entry.legalBasis] ?? entry.legalBasis }}<PrivacyBadge v-if="!entry.legalReviewed" tone="warn">à valider</PrivacyBadge></dd>
                </div>
                <div><dt class="text-(--text2)">Protection</dt><dd class="mt-0.5">{{ entry.protection.map((p) => PROTECTION_LABEL[p] ?? p).join(', ') }}</dd></div>
                <div><dt class="text-(--text2)">Sous-traitants</dt><dd class="mt-0.5">{{ names.length > 0 ? names.join(', ') : 'Aucun' }}</dd></div>
                <div><dt class="text-(--text2)">Durée de conservation</dt><dd class="mt-0.5">{{ entry.retention.summary }}</dd></div>
            </dl>
        </PrivacyPanel>

        <template v-if="canAct">
            <RetentionEditor v-if="adjustable" :entry="entry" :item="item" :scope-org="scopeOrg" @changed="emit('changed')" />
            <PurgePanel v-if="purgeable" :entry="entry" :scope-org="scopeOrg" @changed="emit('changed')" />
        </template>
        <PrivacyPanel v-else><p class="px-5 py-5 text-sm text-(--text2)">Modifier une durée ou purger à la main est réservé au référent données.</p></PrivacyPanel>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { LEGAL_BASIS_LABEL, PROTECTION_LABEL, type CatalogDataType, type CatalogProcessor, type OverviewItem } from '@/services/adminPrivacy';
import type { OrgChoice } from './OrgPicker.vue';
import PrivacyBadge from './PrivacyBadge.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import PurgePanel from './PurgePanel.vue';
import RetentionEditor from './RetentionEditor.vue';

const props = defineProps<{ entry: CatalogDataType; item: OverviewItem; scopeOrg: OrgChoice | null; processors: CatalogProcessor[]; canAct: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const names = computed(() => props.entry.processors.map((id) => props.processors.find((p) => p.id === id)?.name ?? id));
const adjustable = computed(() => props.entry.retention.orgOverridable && props.entry.retention.decision === undefined && props.entry.retention.kind !== 'lifetime');
const purgeable = computed(() => props.entry.purgeStatus === 'running');
</script>
