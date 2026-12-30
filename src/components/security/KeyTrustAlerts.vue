<template>
    <Popup :isOpen="people.length > 0" width="sm" :zIndex="2100" @close="close">
        <template #title>{{ current ? 'Vérifier la clé' : `Contacts à vérifier (${people.length.toLocaleString('fr-FR')})` }}</template>

        <SecurityCode v-if="current" :user-id="current.userId" :name="current.name" :code="code" state="changed" />

        <div v-else class="flex flex-col gap-3">
            <input
                v-if="people.length > SEARCH_FROM" v-model="search" type="search" placeholder="Rechercher une personne…" aria-label="Rechercher une personne" @keydown.stop
                class="w-full bg-(--bg) border border-(--border-color) rounded-xl px-4 py-2 text-sm text-(--text) focus:outline-none focus:border-(--primary)"
            />
            <ul class="-mx-2 flex flex-col">
                <li v-for="p in matching.slice(0, SHOWN_MAX)" :key="p.userId">
                    <button class="w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left hover:bg-(--text)/5" @click="chosen = p.userId">
                        <span class="flex-1 min-w-0 truncate text-sm text-(--text)">{{ $p(p.name) }}</span>
                        <i class="bi bi-chevron-right text-xs text-(--text2)" aria-hidden="true" />
                    </button>
                </li>
            </ul>
            <p v-if="matching.length > SHOWN_MAX" class="text-xs text-(--text2)">
                {{ (matching.length - SHOWN_MAX).toLocaleString('fr-FR') }} autres personnes : précisez la recherche.
            </p>
            <p v-else-if="matching.length === 0" class="text-xs text-(--text2)">Aucun résultat.</p>
        </div>

        <template #footer>
            <button v-if="current && people.length > 1" class="default text-sm" @click="chosen = null">Retour</button>
            <button v-else class="default text-sm" @click="close">Plus tard</button>
            <button v-if="current" class="primary text-sm" :disabled="!code || code === '—'" @click="trust(current)">Codes identiques</button>
        </template>
    </Popup>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import SecurityCode from './SecurityCode.vue';
import { openedOrg } from '@/assets/var';
import { dismissKeyTrustAlert, keyTrustAlerts, keyTrustPanel, trustVerifiedIdentity, type KeyTrustAlert } from '@/assets/utils/keyTrust';
import { identityCodeWith } from '@/assets/utils/identityCode';
import { processPendingKeyRequestsSoon } from '@/services/e2ee/pendingKeyRequests';

/**
 * Contacts dont la clé a changé sans preuve (keyTrust.ts), ouverts depuis la ligne d'une conversation ou les Paramètres :
 * une personne à la fois, validée après comparaison de son code. Liste bornée : une organisation compte des milliers de membres.
 */
const SEARCH_FROM = 6;
const SHOWN_MAX = 50;

type Person = KeyTrustAlert & { name: string };
const names = computed(() => new Map(openedOrg.value?.members?.map((m: any) => [m.userId, m.user?.name as string | undefined]) ?? []));
const people = computed<Person[]>(() => {
    const asked = new Set(keyTrustPanel.value ?? []);
    return keyTrustAlerts.value.filter((a) => asked.has(a.userId)).map((a) => ({ ...a, name: names.value.get(a.userId) || 'Membre inconnu' }));
});

const search = ref('');
const matching = computed(() => {
    const q = search.value.trim().toLocaleLowerCase('fr-FR');
    return q ? people.value.filter((p) => p.name.toLocaleLowerCase('fr-FR').includes(q)) : people.value;
});

const chosen = ref<string | null>(null);
const current = computed(() => people.value.length === 1 ? people.value[0]! : people.value.find((p) => p.userId === chosen.value) ?? null);

const code = ref('');
/** Le code affiché vaut pour CES clés : la même personne avec d'autres clés le fait recalculer. */
const keysOf = (p: Person | null) => p && JSON.stringify([p.userId, p.publicKey, p.publicSignKey]);
watch(() => keysOf(current.value), async (keys) => {
    code.value = '';
    if (!keys) return;
    const value = await identityCodeWith(current.value!).catch(() => '—');
    if (keysOf(current.value) === keys) code.value = value;
}, { immediate: true, flush: 'sync' });

const close = () => { keyTrustPanel.value = null; chosen.value = null; search.value = ''; };

const trust = async (p: Person) => {
    await trustVerifiedIdentity(p.userId, p.publicKey, p.publicSignKey);
    chosen.value = null;
    dismissKeyTrustAlert(p.userId);
    if (people.value.length === 0) close();
    // Ses demandes de clé en attente (salons qu'il ne peut plus lire) peuvent maintenant être servies.
    processPendingKeyRequestsSoon(0);
};
</script>
