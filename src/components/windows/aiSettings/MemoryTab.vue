<template>
    <div class="space-y-8">

        <section class="space-y-3">
            <div class="min-w-0">
                <h3 class="text-lg font-black text-(--text)">Ma mémoire</h3>
                <p class="text-xs text-(--text2) leading-relaxed mt-1 max-w-xl">
                    Ce que Synco AI retient de vous d'une conversation à l'autre, dans cette organisation seulement. Rien n'est retenu sans votre accord :
                    vous validez le texte exact. Vos souvenirs sont chiffrés par votre appareil ; ni vos administrateurs ni l'équipe Synco ne peuvent les lire.
                </p>
            </div>

            <div v-if="loadError" class="card flex items-center gap-3" role="alert">
                <i class="bi bi-wifi-off text-xl text-(--text2)"></i>
                <p class="flex-1 text-sm">{{ memoryErrorText(loadError) }}</p>
                <button class="default px-4 py-2 rounded-xl text-sm" @click="load">Réessayer</button>
            </div>

            <div v-else-if="loading && !snapshot" class="space-y-3" aria-busy="true">
                <div v-for="n in 3" :key="n" class="h-14 rounded-2xl bg-(--bg2) animate-pulse"></div>
            </div>

            <template v-else-if="snapshot">

                <div v-if="!allowed" class="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4 flex items-start gap-3" role="status">
                    <i class="bi bi-lock-fill text-xl text-orange-500 mt-0.5"></i>
                    <div class="min-w-0 space-y-1">
                        <p class="text-sm font-bold text-(--text)">La mémoire n'est pas activée par votre organisation</p>
                        <p class="text-xs text-(--text2) leading-relaxed">Rien n'est ajouté ni transmis à l'agent. Ce que vous aviez déjà retenu reste lisible et vous pouvez l'effacer ici.</p>
                    </div>
                </div>

                <div v-if="count" class="card space-y-1">
                    <p class="text-sm font-semibold">{{ summaryText(count, snapshot.totalBytes) }}<template v-if="count">, sur 100 au plus</template></p>
                    <p v-if="nextExpiry" class="text-xs leading-relaxed" :class="nextExpiry.soon ? 'text-amber-500' : 'text-(--text2)'">
                        Prochain effacement : {{ nextExpiry.when }}. Un souvenir s'efface un an après sa dernière modification, sauf si vous le gardez.
                    </p>
                    <p v-else class="text-xs text-(--text2) leading-relaxed">Un souvenir s'efface un an après sa dernière modification, sauf si vous le gardez.</p>
                </div>

                <div v-if="allowed" class="card flex items-center gap-4">
                    <div class="flex-1 min-w-0 space-y-1">
                        <p class="text-sm font-semibold flex items-center gap-2 flex-wrap">
                            Utiliser ma mémoire
                            <span class="tag"><i class="bi bi-person-circle mr-1"></i>Tout le compte</span>
                        </p>
                        <p class="text-xs text-(--text2) leading-relaxed">
                            Ce réglage suit votre compte : il vaut dans toutes vos organisations et sur tous vos appareils.
                            Éteint, l'agent ne reçoit plus aucun souvenir, ni dans ce navigateur ni sur le serveur IA de l'organisation, et ne vous en propose plus.
                        </p>
                        <p class="text-xs text-(--text2) leading-relaxed">Vos souvenirs restent ici : vous pouvez toujours les lire, les modifier ou les effacer.</p>
                    </div>
                    <label class="switch shrink-0">
                        <input type="checkbox" :checked="enabled" :disabled="toggling" aria-label="Utiliser ma mémoire, pour tout le compte" @change="toggle(($event.target as HTMLInputElement).checked)" />
                        <span class="track"><span class="thumb"></span></span>
                    </label>
                </div>

                <form v-if="allowed" class="card space-y-3" @submit.prevent="addNew">
                    <label for="mem-new" class="text-sm font-semibold block">Retenir quelque chose</label>
                    <textarea id="mem-new" v-model="draft" rows="2" maxlength="500" class="field resize-y" :disabled="full || busy"
                        placeholder="Par exemple : réponds-moi en tableaux quand tu compares des options."></textarea>
                    <div class="flex items-center gap-3 flex-wrap">
                        <label class="sr-only" for="mem-new-cat">Catégorie</label>
                        <select id="mem-new-cat" v-model="draftCategory" class="field !w-auto" :disabled="full || busy">
                            <option value="">Sans catégorie</option>
                            <option v-for="(label, id) in CATEGORY_LABEL" :key="id" :value="id">{{ label }}</option>
                        </select>
                        <span class="text-[11px] text-(--text2) tabular-nums" :class="draft.length > 450 ? 'text-amber-500' : ''">{{ draft.length }} / 500</span>
                        <button type="submit" class="primary px-5 py-2 rounded-xl text-sm font-medium ml-auto" :disabled="!draft.trim() || full || busy">
                            <i class="bi bi-bookmark-plus mr-1.5"></i>Retenir
                        </button>
                    </div>
                    <p v-if="full" class="text-xs text-amber-500">Vous avez atteint les 100 souvenirs : supprimez-en un avant d'en ajouter.</p>
                    <p v-if="formError" class="text-xs text-red-400" role="alert">{{ formError }}</p>
                </form>

                <div v-if="!items.length && !unreadable.length" class="rounded-2xl border border-dashed border-(--border-color) bg-(--bg2) px-5 py-6 flex items-start gap-3">
                    <i class="bi bi-journal-bookmark text-2xl text-(--text2)"></i>
                    <div class="space-y-1">
                        <p class="text-sm font-semibold text-(--text)">Rien de retenu pour l'instant</p>
                        <p class="text-xs text-(--text2) leading-relaxed max-w-md">Dites « retiens que… » dans une conversation, ou ajoutez un souvenir ci-dessus. L'agent peut aussi en proposer un : vous voyez le texte et vous décidez.</p>
                    </div>
                </div>

                <template v-else>
                    <div v-if="items.length > 8" class="relative">
                        <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2)"></i>
                        <input v-model="filter" type="search" class="field !pl-9" placeholder="Chercher dans mes souvenirs" aria-label="Chercher dans mes souvenirs" />
                    </div>

                    <ul class="space-y-2">
                        <li v-for="m in shown" :key="m.id" class="rounded-2xl border border-(--border-color) bg-(--bg2) px-4 py-3">
                            <template v-if="editingId === m.id">
                                <label :for="`mem-edit-${m.id}`" class="sr-only">Texte du souvenir</label>
                                <textarea :id="`mem-edit-${m.id}`" v-model="editText" rows="3" maxlength="500" class="field resize-y"></textarea>
                                <div class="flex items-center gap-2 mt-2">
                                    <span class="text-[11px] text-(--text2) tabular-nums">{{ editText.length }} / 500</span>
                                    <button class="default px-3 py-1.5 rounded-xl text-xs ml-auto" @click="editingId = ''">Annuler</button>
                                    <button class="primary px-4 py-1.5 rounded-xl text-xs font-medium" :disabled="!editText.trim() || busy" @click="saveEdit(m)">Enregistrer</button>
                                </div>
                            </template>
                            <template v-else>
                                <p class="text-sm text-(--text) leading-relaxed break-words whitespace-pre-wrap">{{ m.text }}</p>
                                <div class="flex items-center gap-x-3 gap-y-1 flex-wrap mt-2">
                                    <span v-if="m.category" class="tag">{{ CATEGORY_LABEL[m.category] }}</span>
                                    <span class="text-[11px]" :class="expiry(m).soon ? 'text-amber-500 font-semibold' : 'text-(--text2)'">{{ expiry(m).text }}</span>
                                    <div class="flex items-center gap-1 ml-auto">
                                        <button v-if="allowed" type="button" class="act" :class="expiry(m).soon ? 'text-amber-500' : 'text-(--text2) hover:text-(--text)'" :disabled="busy" @click="keepOne(m.id)">
                                            <i class="bi bi-arrow-repeat"></i> Garder
                                        </button>
                                        <button v-if="allowed" type="button" class="act text-(--text2) hover:text-(--text)" @click="startEdit(m)">
                                            <i class="bi bi-pencil"></i> Modifier
                                        </button>
                                        <button type="button" class="act text-red-400 hover:text-red-300" @click="toRemove = m.id">
                                            <i class="bi bi-trash"></i> Supprimer
                                        </button>
                                    </div>
                                </div>
                            </template>
                        </li>
                        <li v-if="filter && !shown.length" class="text-xs text-(--text2) px-1">Aucun souvenir ne correspond.</li>
                    </ul>

                    <div v-if="unreadable.length" class="rounded-2xl border border-red-500/30 bg-red-500/5 px-4 py-3 flex items-center gap-3" role="status">
                        <i class="bi bi-exclamation-triangle text-red-400"></i>
                        <p class="flex-1 text-xs text-(--text2) leading-relaxed">
                            {{ unreadable.length }} souvenir{{ unreadable.length > 1 ? 's' : '' }} ne peu{{ unreadable.length > 1 ? 'vent' : 't' }} pas être lu{{ unreadable.length > 1 ? 's' : '' }} sur cet appareil
                            (clé différente ou vérification refusée). Ils ne sont jamais transmis à l'agent.
                        </p>
                        <button class="act text-red-400" @click="toRemoveUnreadable = true"><i class="bi bi-trash"></i> Les supprimer</button>
                    </div>
                </template>

                <p v-if="actionError" class="text-xs text-red-400" role="alert">{{ actionError }}</p>

                <div v-if="snapshot.hasKey || count" class="card flex items-center gap-x-4 gap-y-3 flex-wrap">
                    <p class="flex-1 basis-64 text-xs text-(--text2) leading-relaxed">
                        « Tout effacer » supprime vos souvenirs et la clé qui les protège ; une copie de cette clé restée chez le runtime de l'organisation ne lit plus rien.
                        Les souvenirs retenus pour une conversation sont transmis au fournisseur d'IA qui la traite.
                    </p>
                    <button class="default shrink-0 !text-red-400" @click="showEraseAll = true">Tout effacer</button>
                </div>

            </template>
        </section>

    </div>

    <ConfirmDelete
        :show="toRemove !== null"
        itemName="ce souvenir"
        itemType="le souvenir"
        buttonText="Supprimer"
        message="Ce souvenir sera effacé définitivement. L'agent ne pourra plus s'en servir."
        @confirm="confirmRemove"
        @cancel="toRemove = null"
    />
    <ConfirmDelete
        :show="toRemoveUnreadable"
        itemName="les souvenirs illisibles"
        itemType="les souvenirs"
        buttonText="Supprimer"
        message="Ces souvenirs ne peuvent pas être lus sur cet appareil. Ils seront effacés définitivement."
        @confirm="confirmRemoveUnreadable"
        @cancel="toRemoveUnreadable = false"
    />
    <ConfirmDelete
        :show="showEraseAll"
        itemName="toute ma mémoire"
        itemType="la mémoire"
        buttonText="Tout effacer"
        message="Tous vos souvenirs dans cette organisation et leur clé de chiffrement seront effacés définitivement."
        @confirm="confirmEraseAll"
        @cancel="showEraseAll = false"
    />
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import { useOrgMemory } from '@/services/aiMemory/useOrgMemory';
import { CATEGORY_LABEL, expiryInfo, memoryErrorText, summaryText } from '@/services/aiMemory/memoryView';
import type { MemoryCategory } from '@/services/aiMemory/memoryCrypto';
import type { MemoryItem } from '@/services/aiMemory/memoryService';

const toast = useToast();
const orgId = computed(() => openedOrg.value?.id);
const { snapshot, loading, loadError, allowed, enabled, items, unreadable, count, full, load, save, keep, remove, eraseAll, setEnabled } = useOrgMemory(orgId);

const now = ref(Date.now());
const expiry = (m: MemoryItem) => expiryInfo(m.expiresAt, now.value);
const nextExpiry = computed(() => {
    const first = [...items.value, ...unreadable.value].map(m => m.expiresAt).sort((a, b) => a.getTime() - b.getTime())[0];
    if (!first) return null;
    const info = expiryInfo(first, now.value);
    return { soon: info.soon, when: info.text.replace(/^Effacé /, '') };
});

const busy = ref(false);
const formError = ref('');
const actionError = ref('');
const filter = ref('');
const shown = computed(() => {
    const q = filter.value.trim().toLowerCase();
    return q ? items.value.filter(m => m.text.toLowerCase().includes(q)) : items.value;
});

const draft = ref('');
const draftCategory = ref<'' | MemoryCategory>('');
const addNew = async () => {
    if (busy.value) return;
    busy.value = true;
    formError.value = '';
    const err = await save({ text: draft.value, ...(draftCategory.value && { category: draftCategory.value }) });
    busy.value = false;
    if (err) return void (formError.value = err);
    draft.value = '';
    draftCategory.value = '';
    toast.show('Souvenir retenu.', 'success');
};

const editingId = ref('');
const editText = ref('');
const startEdit = (m: MemoryItem) => { editingId.value = m.id; editText.value = m.text; };
const saveEdit = async (m: MemoryItem) => {
    busy.value = true;
    actionError.value = '';
    const err = await save({ id: m.id, text: editText.value, ...(m.category && { category: m.category }), ...(m.source && { source: m.source }) });
    busy.value = false;
    if (err) return void (actionError.value = err);
    editingId.value = '';
    toast.show('Souvenir modifié.', 'success');
};

const keepOne = async (id: string) => {
    busy.value = true;
    actionError.value = '';
    const err = await keep(id);
    busy.value = false;
    if (err) return void (actionError.value = err);
    toast.show('Souvenir gardé un an de plus.', 'success');
};

const toRemove = ref<string | null>(null);
const confirmRemove = async () => {
    const id = toRemove.value;
    toRemove.value = null;
    if (!id) return;
    actionError.value = (await remove(id)) ?? '';
};

const toRemoveUnreadable = ref(false);
const confirmRemoveUnreadable = async () => {
    toRemoveUnreadable.value = false;
    for (const u of [...unreadable.value]) {
        const err = await remove(u.id);
        if (err) return void (actionError.value = err);
    }
};

const showEraseAll = ref(false);
const confirmEraseAll = async () => {
    showEraseAll.value = false;
    const err = await eraseAll();
    if (err) return void (actionError.value = err);
    toast.show('Mémoire effacée.', 'success');
};

const toggling = ref(false);
const toggle = async (on: boolean) => {
    toggling.value = true;
    actionError.value = '';
    const err = await setEnabled(on);
    toggling.value = false;
    if (err) return void (actionError.value = err);
    toast.show(on ? 'Mémoire activée sur tout votre compte.' : 'Mémoire désactivée sur tout votre compte : l\'agent n\'y a plus accès.', 'success');
};

onMounted(load);
watch(orgId, load);
</script>

<style scoped>
.card { background: var(--bg2); border: 1px solid var(--border-color); border-radius: 0.75rem; padding: 0.75rem 1rem; }
.field { width: 100%; background: var(--bg); border: 1px solid var(--border-color); padding: 0.65rem 0.9rem; font-size: 0.875rem; border-radius: 0.75rem; color: var(--text); }
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.act { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.75rem; padding: 0.375rem 0.625rem; border-radius: 0.625rem; transition: background-color .15s; }
.act:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 8%, transparent); }
.act:focus-visible, .switch input:focus-visible + .track { outline: 2px solid var(--primary); outline-offset: 2px; }
.tag { font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 999px; color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, transparent); }
.switch { position: relative; display: inline-flex; cursor: pointer; }
.switch input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; cursor: pointer; }
.track { width: 2.5rem; height: 1.4rem; border-radius: 999px; background: color-mix(in srgb, var(--text) 10%, transparent); box-shadow: inset 0 0 0 2px var(--text2); transition: background-color .15s, box-shadow .15s; position: relative; }
.thumb { position: absolute; top: 0.2rem; left: 0.2rem; width: 1rem; height: 1rem; border-radius: 999px; background: var(--text2); transition: transform .15s, background-color .15s; }
.switch input:checked + .track { background: var(--primary); box-shadow: none; }
.switch input:checked + .track .thumb { background: var(--bg); }
.switch input:disabled + .track { opacity: .55; }
.switch input:checked + .track .thumb { transform: translateX(1.1rem); }
@media (prefers-reduced-motion: reduce) { .track, .thumb { transition: none; } }
</style>
