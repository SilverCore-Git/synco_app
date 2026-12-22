<template>

    <div @click="isOpen = true">
        <slot />
    </div>

    <Popup :is-open="isOpen" width="lg" @close="close">

        <template #title>Nouvel espace</template>

        <form id="create-space-form" class="grid gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" @submit.prevent="submit">

            <div class="flex flex-col gap-6 min-w-0">

                <div class="flex flex-col gap-2">
                    <label for="create-space-name" class="text-xs font-bold text-(--text2) uppercase tracking-wider">Nom</label>
                    <input
                        id="create-space-name"
                        ref="nameInput"
                        v-model="name"
                        type="text"
                        maxlength="255"
                        autocomplete="off"
                        placeholder="Ex : Marketing, Produit…"
                        :disabled="submitting"
                        class="w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl px-4 py-3 text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/20 transition-all"
                    />
                </div>

                <div class="flex flex-col gap-2">
                    <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Icône <span class="normal-case font-normal tracking-normal">· facultative</span></span>
                    <div class="flex items-center gap-4">
                        <EntityIcon
                            :name="name"
                            :logo="logo"
                            :size="64"
                            class="rounded-xl bg-(--bg2)"
                            :class="logo ? 'border border-(--text)/10' : 'border border-dashed border-(--text)/20'"
                        />
                        <div class="flex gap-2">
                            <button
                                type="button"
                                :disabled="submitting"
                                class="px-3 py-2 rounded-lg bg-(--text)/5 text-(--text) text-sm font-semibold hover:bg-(--text)/10 transition-colors disabled:opacity-40"
                                @click="iconSelector?.pickFile()"
                            >
                                {{ logo ? 'Changer' : 'Choisir une image' }}
                            </button>
                            <button
                                v-if="logo"
                                type="button"
                                :disabled="submitting"
                                class="px-3 py-2 rounded-lg text-(--text2) text-sm hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                                @click="logo = ''"
                            >
                                Retirer
                            </button>
                        </div>
                    </div>
                    <IconSelector ref="iconSelector" type="square" compact :model-value="logo" @on-base64="(b64: string) => logo = b64" />
                </div>

            </div>

            <div class="flex flex-col gap-3 min-w-0">
                <div class="flex items-baseline justify-between gap-3">
                    <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Membres</span>
                    <span class="text-xs text-(--text2)">{{ countLabel }}</span>
                </div>
                <ChoiceGroup
                    v-model="membersMode"
                    aria-label="Membres de l'espace"
                    :disabled="submitting"
                    :options="MODES"
                />
                <MemberSelector v-if="membersMode === 'pick'" v-model="selection" :disabled="submitting" />
                <p v-else class="text-sm text-(--text2)">Les {{ orgMemberIds.length.toLocaleString('fr-FR') }} membres actuels de l'organisation.</p>
            </div>

            <div v-if="error" role="alert" class="sm:col-span-2 flex items-start gap-2 p-3 rounded-xl bg-red-500/10 text-red-400 text-sm">
                <i class="bi bi-exclamation-circle mt-0.5" />
                <span>{{ error }}</span>
            </div>

        </form>

        <template #footer>

            <div class="mr-auto self-center max-sm:hidden flex items-center gap-2 text-xs text-(--text2)" title="Créés avec l'espace, chacun dans sa catégorie">
                <span>Inclus</span>
                <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-(--text)/5 text-(--text)"><i class="bi bi-hash" />général</span>
                <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-(--text)/5 text-(--text)"><i class="bi bi-volume-up-fill" />général</span>
            </div>

            <button type="button" class="default" :disabled="submitting" @click="close">Annuler</button>

            <button
                type="submit"
                form="create-space-form"
                class="primary"
                :class="submitting ? 'loader' : ''"
                :disabled="!name.trim() || submitting"
            >
                Créer l'espace
            </button>

        </template>

    </Popup>

</template>

<script setup lang="ts">

import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Popup from '@/components/Popup.vue';
import IconSelector from '@/components/common/IconSelector.vue';
import EntityIcon from '@/components/common/EntityIcon.vue';
import ChoiceGroup, { type ChoiceOption } from '@/components/common/ChoiceGroup.vue';
import MemberSelector from '@/components/common/MemberSelector.vue';
import { openedOrg, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import { resolveMemberSelection, type MemberSelection } from '@/assets/utils/memberDirectory';
import { apiErrorMessage, useCreateForm } from '@/composables/useCreateForm';
import { useToast } from '@/composables/useToast';
import { createEncryptedThread, threadKeyWarning } from '@/services/threadCreation';
import type { Category, User } from '@/types/types';

const route = useRoute();
const router = useRouter();
const toast = useToast();

const MODES: ChoiceOption<'org' | 'pick'>[] = [
    { value: 'org', label: "Toute l'organisation" },
    { value: 'pick', label: 'Choisir' },
];

const isOpen = ref(false);
const name = ref('');
const logo = ref('');
const membersMode = ref<'org' | 'pick'>('pick');
const selection = ref<MemberSelection>({ userIds: [], roleIds: [] });
const nameInput = ref<HTMLInputElement | null>(null);
const iconSelector = ref<InstanceType<typeof IconSelector> | null>(null);

const { submitting, error, run, reset } = useCreateForm();

const myId = computed(() => user.value?.id ?? '');
const orgMemberIds = computed(() => (openedOrg.value?.members ?? []).map(m => m.userId));

/** Membres de l'espace tels qu'ils seront envoyés : l'utilisateur courant toujours compris. */
const chosenIds = computed(() => {
    const ids = membersMode.value === 'org' ? orgMemberIds.value : resolveMemberSelection(selection.value);
    return [...new Set([...ids, myId.value].filter(Boolean))];
});

const countLabel = computed(() => {
    const others = chosenIds.value.length - 1;
    if (membersMode.value === 'org') return `${chosenIds.value.length.toLocaleString('fr-FR')} membres`;
    return others > 0 ? `Vous + ${others.toLocaleString('fr-FR')} membre${others > 1 ? 's' : ''}` : 'Vous seul';
});

watch(isOpen, async (open) => {
    if (!open) return;
    name.value = '';
    logo.value = '';
    membersMode.value = 'pick';
    selection.value = { userIds: [], roleIds: [] };
    reset();
    await nextTick();
    nameInput.value?.focus();
});

const close = () => {
    if (!submitting.value) isOpen.value = false;
};

/**
 * Les deux salons « général » de l'espace, un dans chaque catégorie créée par l'API. Un échec ici ne défait
 * pas l'espace : il est signalé, et l'espace reste utilisable (on peut y créer un salon à la main).
 */
const createGeneralThreads = async (spaceId: string, categories: Category[], memberIds: string[]) => {
    const byIndex = [...categories].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const textCat = categories.find(c => c.name === 'Salons textuels') ?? byIndex[0];
    const vocalCat = categories.find(c => c.name === 'Salons vocaux') ?? byIndex[1];
    const ids = new Set(memberIds);
    const recipients = (openedOrg.value?.members ?? []).filter(m => m.user && ids.has(m.userId)).map(m => m.user as User);

    const failures: string[] = [];
    // Plus grand nombre de membres sans clé sur les deux salons (les mêmes destinataires pour les deux).
    let skipped: string[] = [];
    const undelivered = new Set<string>();
    for (const [cat, type] of [[textCat, 'text'], [vocalCat, 'vocal']] as const) {
        if (!cat) continue;
        try {
            const r = await createEncryptedThread({ scope: 'space', scopeId: spaceId, categoryId: cat.id, index: 1, name: 'général', type, recipients });
            if (r.skipped.length > skipped.length) skipped = r.skipped;
            r.undelivered.forEach(id => undelivered.add(id));
        } catch (e) {
            failures.push(e instanceof Error ? e.message : String(e));
        }
    }
    if (failures.length) toast.show(`L'espace est créé, mais un salon « général » n'a pas pu l'être : ${failures[0]}`, 'error');
    const warning = threadKeyWarning(skipped, [...undelivered]);
    if (warning) toast.show(`Salons « général » : ${warning.charAt(0).toLowerCase()}${warning.slice(1)}`, 'warning', undelivered.size ? 10000 : 6000);
};

const submit = () => run(async () => {
    const trimmed = name.value.trim();
    if (!trimmed) return;
    const orgId = route.params.orgId as string;
    const membersId = chosenIds.value;

    const res = await sfetch(`/api/spaces/org/${orgId}`, {
        method: 'POST',
        body: JSON.stringify({ name: trimmed, logo: logo.value, membersId }),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "Impossible de créer l'espace, réessayez."));
    const space = await res.json();
    if (space?.error) throw new Error(typeof space.error === 'string' ? space.error : "Impossible de créer l'espace, réessayez.");

    await createGeneralThreads(space.id, space.categories ?? [], membersId);

    // Recharger l'organisation : l'espace, ses catégories et ses salons arrivent ensemble.
    const fresh = await sfetch(`/api/orgs/${orgId}`);
    if (fresh.ok) openedOrg.value = await fresh.json();

    isOpen.value = false;
    router.push({ name: 'SpaceView', params: { orgId, spaceId: space.id } });
});

</script>
