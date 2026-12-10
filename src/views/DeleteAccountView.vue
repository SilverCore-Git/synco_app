<template>

    <div class="h-full flex flex-col overflow-hidden bg-(--bg2) text-(--text)">

        <nav class="shrink-0 bg-(--bg)/80 backdrop-blur-xl border-b border-(--text)/5 px-6 py-4">
            <div class="max-w-3xl mx-auto flex items-center gap-4">
                <router-link to="/" class="p-2 hover:bg-(--text)/5 rounded-xl transition-colors" aria-label="Retour">
                    <i class="bi bi-arrow-left text-xl" />
                </router-link>
                <h1 class="text-xl font-black uppercase tracking-wider">Supprimer mon compte</h1>
            </div>
        </nav>

        <main class="flex-1 min-h-0 overflow-y-auto">
            <div class="max-w-3xl mx-auto p-6 flex flex-col gap-6">

                <div v-if="loading" class="flex justify-center py-10">
                    <SpinLoader />
                </div>

                <p v-else-if="loadError" class="text-sm text-red-500">{{ loadError }}</p>

                <template v-else-if="preview">

                    <p class="text-sm text-(--text2) leading-relaxed">
                        Connecté en tant que <span class="font-bold text-(--text)">{{ user?.email || user?.name }}</span>.
                        La suppression est définitive : votre identifiant de connexion est effacé et vous ne pourrez plus
                        vous connecter avec ce compte.
                    </p>

                    <!-- Blocages : la suppression est impossible tant qu'ils existent. -->
                    <section v-if="ownedOrgs.length || isSuperAdmin" class="p-6 bg-amber-500/5 border border-amber-500/30 rounded-2xl flex flex-col gap-3">
                        <h2 class="font-bold flex items-center gap-2">
                            <i class="bi bi-exclamation-triangle-fill text-amber-500" />
                            Suppression impossible pour l'instant
                        </h2>
                        <p v-if="isSuperAdmin" class="text-sm text-(--text2)">
                            Le compte super-administrateur ne peut pas être supprimé.
                        </p>
                        <template v-if="ownedOrgs.length">
                            <p class="text-sm text-(--text2)">
                                Vous êtes propriétaire {{ ownedOrgs.length > 1 ? 'des organisations suivantes' : 'de l\'organisation suivante' }}.
                                Transférez-en la propriété à un autre membre ou supprimez-{{ ownedOrgs.length > 1 ? 'les' : 'la' }} d'abord.
                            </p>
                            <ul class="flex flex-col gap-2">
                                <li v-for="org in ownedOrgs" :key="org.id">
                                    <router-link
                                        :to="{ name: 'OrgSettingsGeneral', params: { orgId: org.id } }"
                                        class="flex items-center justify-between gap-3 bg-(--bg) border border-(--border-color) rounded-xl px-4 py-3 hover:border-(--primary)/40 transition-colors"
                                    >
                                        <span class="font-bold truncate">{{ org.name }}</span>
                                        <span class="text-xs text-(--primary) shrink-0">Réglages de l'organisation <i class="bi bi-arrow-right" /></span>
                                    </router-link>
                                </li>
                            </ul>
                        </template>
                    </section>

                    <div class="grid gap-4 sm:grid-cols-2">
                        <section class="p-6 bg-(--bg) border border-red-500/20 rounded-2xl flex flex-col gap-3">
                            <h2 class="font-bold flex items-center gap-2">
                                <i class="bi bi-trash-fill text-red-500" />
                                Ce qui est supprimé
                            </h2>
                            <ul class="flex flex-col gap-2 text-sm text-(--text2)">
                                <li v-for="item in DELETED" :key="item" class="flex gap-2">
                                    <i class="bi bi-x-lg text-red-500 shrink-0 mt-0.5" />
                                    <span>{{ item }}</span>
                                </li>
                            </ul>
                        </section>

                        <section class="p-6 bg-(--bg) border border-(--border-color) rounded-2xl flex flex-col gap-3">
                            <h2 class="font-bold flex items-center gap-2">
                                <i class="bi bi-building-fill text-(--primary)" />
                                Ce qui reste dans les organisations
                            </h2>
                            <ul class="flex flex-col gap-2 text-sm text-(--text2)">
                                <li v-for="item in KEPT" :key="item" class="flex gap-2">
                                    <i class="bi bi-check-lg text-(--primary) shrink-0 mt-0.5" />
                                    <span>{{ item }}</span>
                                </li>
                            </ul>
                            <p class="text-xs text-(--text2) mt-auto">
                                Ces contenus appartiennent aussi aux autres membres ; ils s'afficheront sous le nom « Utilisateur supprimé ».
                            </p>
                        </section>
                    </div>

                    <section v-if="preview.memberships.length" class="p-6 bg-(--bg) border border-(--border-color) rounded-2xl flex flex-col gap-3">
                        <h2 class="font-bold">Organisations que vous quitterez</h2>
                        <div class="flex flex-wrap gap-2">
                            <span
                                v-for="org in preview.memberships"
                                :key="org.id"
                                class="px-3 py-1.5 rounded-lg bg-(--bg2) text-sm font-medium"
                            >{{ org.name }}</span>
                        </div>
                    </section>

                    <form
                        class="p-6 bg-red-500/5 border border-red-500/20 rounded-2xl flex flex-col gap-4"
                        @submit.prevent="confirmDeletion"
                    >
                        <h2 class="font-bold text-red-500">Confirmer la suppression</h2>

                        <div class="flex flex-col gap-2">
                            <label for="delete-password" class="text-xs font-bold uppercase tracking-widest text-(--text2)">Mot de passe</label>
                            <input
                                id="delete-password"
                                v-model="password"
                                type="password"
                                autocomplete="current-password"
                                :disabled="blocked || deleting"
                                class="w-full bg-(--bg) border border-(--border-color) rounded-xl px-4 py-3 text-(--text) focus:outline-none focus:border-(--primary) focus:ring-1 focus:ring-(--primary) transition-all shadow-inner disabled:opacity-50"
                            />
                        </div>

                        <label class="flex items-start gap-3 text-sm cursor-pointer select-none">
                            <input v-model="understood" type="checkbox" :disabled="blocked || deleting" class="mt-1 accent-red-500" />
                            <span>Je comprends que la suppression de mon compte est définitive et ne peut pas être annulée.</span>
                        </label>

                        <p v-if="submitError" class="text-sm text-red-500" role="alert">{{ submitError }}</p>

                        <div class="flex justify-end">
                            <button
                                type="submit"
                                class="danger flex items-center gap-2 whitespace-nowrap text-sm"
                                :class="{ loader: deleting }"
                                :disabled="!canSubmit"
                            >
                                <i class="bi bi-trash-fill" />
                                Supprimer définitivement mon compte
                            </button>
                        </div>
                    </form>

                </template>

            </div>
        </main>

    </div>

</template>

<script lang="ts" setup>

import { computed, onMounted, ref } from 'vue';
import sfetch from '@/assets/utils/sfetch';
import { user } from '@/assets/var';
import { logoutEverywhere } from '@/assets/keycloak';
import { disconnectSocket } from '@/composables/useWSocket';
import { deleteMyAccount } from '@/services/accountDeletion';
import { pinRecoveryActors, pinRecoveryConfigured } from '@/assets/e2eeV4/pinRecoveryApi';
import SpinLoader from '@/components/SpinLoader.vue';

type OrgRef = { id: string; name: string };
type Blocker = { code: 'SUPER_ADMIN' } | { code: 'OWNS_ORGS'; orgs: OrgRef[] };
type DeletionPreview = { blockers: Blocker[]; memberships: OrgRef[] };

// Miroir de privacy/accountDeletion.ts (synco_api) — à garder aligné.
const DELETED = [
    'Votre identifiant de connexion et votre mot de passe',
    'Votre profil : nom, photo, poste, description',
    'Vos appareils, clés de chiffrement et code PIN',
    'Vos notifications et préférences',
    'Vos conversations avec l\'assistant IA',
    'Vos notes (messages envoyés à vous-même) et leurs pièces jointes',
    'Vos rappels, partages d\'agenda et agendas externes connectés',
    'Vos tickets d\'aide et support',
    'Les liens de partage publics que vous avez créés (révoqués)',
];

const KEPT = [
    'Vos messages dans les salons',
    'Vos messages privés échangés avec d\'autres membres',
    'Les fichiers et dossiers que vous avez déposés',
    'Les tâches, listes et événements que vous avez créés',
    'Les webhooks que vous avez configurés',
];

const loading = ref(true);
const loadError = ref<string | null>(null);
const preview = ref<DeletionPreview | null>(null);

const password = ref('');
const understood = ref(false);
const deleting = ref(false);
const submitError = ref<string | null>(null);

const ownedOrgs = computed<OrgRef[]>(() => {
    const b = preview.value?.blockers.find(b => b.code === 'OWNS_ORGS');
    return b && b.code === 'OWNS_ORGS' ? b.orgs : [];
});
const isSuperAdmin = computed(() => !!preview.value?.blockers.some(b => b.code === 'SUPER_ADMIN'));
const blocked = computed(() => (preview.value?.blockers.length ?? 0) > 0);
const canSubmit = computed(() => !blocked.value && !deleting.value && understood.value && password.value.length > 0);

const loadPreview = async () => {
    loading.value = true;
    loadError.value = null;
    try {
        const res = await sfetch('/api/users/me/deletion');
        if (!res.ok) throw new Error();
        preview.value = await res.json();
    } catch {
        loadError.value = 'Impossible de charger les informations de votre compte. Réessayez plus tard.';
    } finally {
        loading.value = false;
    }
};

const confirmDeletion = async () => {
    if (!canSubmit.value) return;
    deleting.value = true;
    submitError.value = null;
    try {
        // Le compte d'abord, seul juge ; puis le keyguard au mieux (services/accountDeletion.ts).
        const outcome = await deleteMyAccount({
            keyguardConfigured: pinRecoveryConfigured,
            disableKeyguard: () => pinRecoveryActors.guard.disable(),
            async deleteMe() {
                const res = await sfetch('/api/users/me', {
                    method: 'DELETE',
                    body: JSON.stringify({ password: password.value }),
                });
                const err = res.ok ? {} : await res.json().catch(() => ({}));
                return { ok: res.ok, status: res.status, error: (err as { error?: string }).error };
            },
        });
        if (outcome.ok) {
            disconnectSocket();
            logoutEverywhere();
            return;
        }
        submitError.value = outcome.error || 'La suppression a échoué.';
        // Un blocage apparu entre-temps (org créée ailleurs) : on rafraîchit.
        if (outcome.status === 409 || outcome.status === 403) await loadPreview();
    } catch {
        submitError.value = 'Une erreur est survenue. Réessayez.';
    } finally {
        deleting.value = false;
    }
};

onMounted(loadPreview);

</script>
