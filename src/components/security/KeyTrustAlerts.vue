<template>
    <Popup :isOpen="keyTrustPanelOpen && alerts.length > 0" width="lg" :zIndex="2100" @close="postponeKeyTrustAlerts">
        <template #title>{{ alerts.length > 1 ? `Clés de sécurité à vérifier (${alerts.length.toLocaleString('fr-FR')})` : 'Clé de sécurité à vérifier' }}</template>

        <div class="flex flex-col gap-4">
            <div class="flex items-start gap-3 p-3 rounded-lg bg-red-500/10 border border-red-500/20">
                <i class="bi bi-exclamation-triangle-fill text-red-400 mt-0.5" />
                <p class="text-xs text-red-400 leading-relaxed">
                    {{ alerts.length > 1 ? 'Ces personnes ont changé de clés' : 'Cette personne a changé de clés' }}, et Synco ne peut pas le confirmer.
                    C'est souvent une mise à jour ou une réinitialisation, mais ce peut aussi être un tiers qui tente d'intercepter vos échanges.
                    D'ici là, aucune clé de salon, d'espace ou de conversation ne {{ alerts.length > 1 ? 'leur' : 'lui' }} est transmise.
                </p>
            </div>

            <p class="text-sm text-(--text2) leading-relaxed">
                Comparez le code avec la personne par un autre moyen (appel, en personne). Elle le trouve dans votre
                conversation privée, sous « Code de sécurité ».
            </p>

            <input
                v-if="alerts.length > SEARCH_FROM" v-model="search" type="search" placeholder="Rechercher une personne…" aria-label="Rechercher une personne" @keydown.stop
                class="w-full bg-(--bg) border border-(--border-color) rounded-xl px-4 py-2 text-sm text-(--text) focus:outline-none focus:border-(--primary)"
            />

            <ul class="flex flex-col gap-2">
                <li v-for="a in shown" :key="a.userId" class="rounded-xl bg-(--bg2) border border-(--border-color)">
                    <button class="w-full flex items-center gap-3 px-4 py-3 text-left" :aria-expanded="openId === a.userId" @click="toggle(a)">
                        <span class="flex-1 min-w-0">
                            <span class="block text-sm font-semibold text-(--text) truncate">{{ $p(a.name) }}</span>
                            <span class="block text-xs text-(--text2)">{{ REASONS[a.reason] }}</span>
                        </span>
                        <i class="bi bi-chevron-down text-(--text2) transition-transform" :class="{ 'rotate-180': openId === a.userId }" aria-hidden="true" />
                    </button>
                    <div v-if="openId === a.userId" class="px-4 pb-4 flex flex-col gap-3">
                        <span class="text-sm font-mono tracking-wider break-all text-center text-(--text)">{{ code }}</span>
                        <button class="danger self-end text-sm" :disabled="!code || code === '—'" @click="trust(a)">Le code est identique</button>
                    </div>
                </li>
            </ul>

            <p v-if="matching.length > shown.length" class="text-xs text-(--text2)">
                {{ (matching.length - shown.length).toLocaleString('fr-FR') }} autres personnes : précisez la recherche pour les trouver.
            </p>
            <p v-else-if="matching.length === 0" class="text-xs text-(--text2)">Aucune personne ne correspond à cette recherche.</p>
        </div>

        <template #footer>
            <button @click="postponeKeyTrustAlerts" class="default">Plus tard</button>
        </template>
    </Popup>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import { openedOrg } from '@/assets/var';
import {
    dismissKeyTrustAlert, keyTrustAlerts, keyTrustPanelOpen, postponeKeyTrustAlerts, trustVerifiedIdentity, type KeyTrustAlert,
} from '@/assets/utils/keyTrust';
import { identityCodeWith } from '@/assets/utils/identityCode';
import { processPendingKeyRequestsSoon } from '@/services/e2ee/pendingKeyRequests';

/**
 * Clés publiques refusées par un chemin automatique de partage de clés (keyTrust.ts, audit FC1) : toutes dans UN écran,
 * chacune validée après comparaison de son code. Liste bornée : une organisation compte des milliers de membres.
 * Composant maison, jamais de dialogue natif.
 */
const SEARCH_FROM = 6;
const SHOWN_MAX = 50;
const REASONS: Record<KeyTrustAlert['reason'], string> = {
    unproven: "Le renouvellement de ses clés n'a pas pu être prouvé",
    changed: 'Ses clés ont été remplacées',
};

type Row = KeyTrustAlert & { name: string };
const names = computed(() => new Map(openedOrg.value?.members?.map((m: any) => [m.userId, m.user?.name as string | undefined]) ?? []));
const alerts = computed<Row[]>(() => keyTrustAlerts.value.map(a => ({ ...a, name: names.value.get(a.userId) || 'Membre inconnu' })));

const search = ref('');
const matching = computed(() => {
    const q = search.value.trim().toLocaleLowerCase('fr-FR');
    return q ? alerts.value.filter(a => a.name.toLocaleLowerCase('fr-FR').includes(q)) : alerts.value;
});
const shown = computed(() => matching.value.slice(0, SHOWN_MAX));

const openId = ref('');
const code = ref('');
const open = async (a: Row) => {
    openId.value = a.userId;
    code.value = '';
    const value = await identityCodeWith(a).catch(() => '—');
    if (openId.value === a.userId) code.value = value;
};
const toggle = (a: Row) => { if (openId.value === a.userId) openId.value = ''; else void open(a); };
// Une seule personne : son code est visible tout de suite.
watch(alerts, (list) => {
    if (list.length === 1 && openId.value !== list[0]!.userId) void open(list[0]!);
}, { immediate: true });

const trust = async (a: Row) => {
    await trustVerifiedIdentity(a.userId, a.publicKey, a.publicSignKey);
    openId.value = '';
    dismissKeyTrustAlert(a.userId);
    // Ses demandes de clé en attente (salons qu'il ne peut plus lire) peuvent maintenant être servies.
    processPendingKeyRequestsSoon(0);
};
</script>
