<template>

    <div v-if="$slots.default" @click.stop="open">
        <slot />
    </div>

    <Popup :is-open="isOpen" @close="closeModal">

        <template #title>Créer un salon</template>

        <form @submit.prevent="handleSubmit" class="space-y-5">

        <div class="flex gap-2 flex-col">

            <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                Type de salon
            </label>

            <div class="relative flex flex-col p-1 bg-(--bg2)/20 rounded-xl border border-(--border-color)">
                
                <div class="absolute top-1 bottom-1 left-1 right-1 pointer-events-none flex flex-col">
                    <div 
                        class="w-full h-1/2 bg-(--text)/10 rounded-lg shadow-sm transition-transform duration-300 ease-out"
                        :class="form.type === 'text' ? 'translate-y-0' : 'translate-y-full'"
                    ></div>
                </div>

                <button 
                    @click="form.type = 'text'"
                    type="button"
                    :class="[
                        'relative w-full flex justify-start items-center gap-3 pl-3 py-2 text-lg rounded-lg transition-colors z-10', 
                        form.type === 'text' ? 'text-(--text)' : 'text-(--text)/40 hover:text-(--text)/60'
                    ]"
                >
                    <i class="bi bi-hash" />
                    <span>Texte</span>
                </button>

                <button 
                    @click="form.type = 'vocal'"
                    type="button"
                    :class="[
                        'relative w-full flex justify-start items-center gap-3 pl-3 py-2 text-lg rounded-lg transition-colors z-10', 
                        form.type === 'vocal' ? 'text-(--text)' : 'text-(--text)/40 hover:text-(--text)/60'
                    ]"
                >
                    <i class="bi bi-volume-up-fill" />
                    <span>Vocal</span>
                </button>
            </div>

        </div>

        <div class="flex gap-2 flex-col">

            <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                Nom du salon
            </label>

            <input 
                v-model="form.name"
                type="text" 
                placeholder="Ex: Marketing, Dev, Général..."
                ref="nameInput"
                class="
                    w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl 
                    px-4 py-3 text-(--text) placeholder:text-(--text2) 
                    focus:outline-none focus:border-(--primary)/50 focus:ring-1
                    focus:ring-(--primary)/20 transition-all
                "
                :disabled="loading"
            />

        </div>

        <div v-if="canHere('THREAD_CREATE_PRIVATE')" class="flex items-center justify-between mt-2">
            <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                Salon Privé
            </label>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" v-model="form.isPrivate" class="sr-only peer">
              <div class="w-11 h-6 bg-black/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) border border-(--text)/5"></div>
            </label>
        </div>

        <div v-if="form.isPrivate" class="flex flex-col gap-2">
            <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                Membres ayant accès (Lecture & Écriture)
            </label>
            <div class="max-h-32 overflow-y-auto bg-(--bg2)/20 border border-(--text)/10 rounded-xl p-2 flex flex-col gap-1 custom-scrollbar">
                <label v-for="member in availableMembers" :key="member.user!.id" class="flex items-center gap-3 p-2 hover:bg-(--text)/5 rounded-lg cursor-pointer transition-colors">
                    <input type="checkbox" :value="member.user!.id" v-model="form.accessMembersId" class="w-4 h-4 rounded bg-black/20 border-(--text)/10 text-(--primary) focus:ring-0 focus:ring-offset-0 cursor-pointer accent-(--primary)" />
                    <img :src="member.user!.avatarUrl || defaultAvatar(member.user!.name)" class="w-6 h-6 rounded-full object-cover" />
                    <span class="text-sm text-(--text) font-medium">{{ member.user!.name }}</span>
                </label>
                <div v-if="availableMembers.length === 0" class="text-xs text-(--text)/40 p-2 text-center">Aucun membre disponible</div>
            </div>
            <p class="text-[10px] text-(--text)/40 leading-relaxed mt-1">Si vous ne sélectionnez personne, vous serez le seul à pouvoir voir et accéder à ce salon.</p>
        </div>

        <div v-if="form.type !== 'vocal'">
            <div class="flex items-center justify-between mt-2">
                <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                    Salon en lecture seule
                </label>
                <label class="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" v-model="form.isReadOnly" class="sr-only peer">
                <div class="w-11 h-6 bg-black/40 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) border border-(--text)/5"></div>
                </label>
            </div>

            <div v-if="form.isReadOnly" class="flex flex-col gap-2 mt-2">
                <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                    Membres autorisés à écrire
                </label>
                <div class="max-h-32 overflow-y-auto bg-(--bg2)/20 border border-(--text)/10 rounded-xl p-2 flex flex-col gap-1 custom-scrollbar">
                    <label v-for="member in availableMembers" :key="member.user!.id" class="flex items-center gap-3 p-2 hover:bg-(--text)/5 rounded-lg cursor-pointer transition-colors">
                        <input type="checkbox" :value="member.user!.id" v-model="form.writersId" class="w-4 h-4 rounded bg-black/20 border-(--text)/10 text-(--primary) focus:ring-0 focus:ring-offset-0 cursor-pointer accent-(--primary)" />
                        <img :src="member.user!.avatarUrl || defaultAvatar(member.user!.name)" class="w-6 h-6 rounded-full object-cover" />
                        <span class="text-sm text-(--text) font-medium">{{ member.user!.name }}</span>
                    </label>
                    <div v-if="availableMembers.length === 0" class="text-xs text-(--text)/40 p-2 text-center">Aucun membre disponible</div>
                </div>
                <p class="text-[10px] text-(--text)/40 leading-relaxed mt-1">Les administrateurs de l'organisation et vous-même pouvez toujours envoyer des messages. Sélectionnez d'autres membres si nécessaire.</p>
            </div>
        </div>

        </form>

        <template #footer>

        <button 
            @click="closeModal" 
            class="default"
            :disabled="loading"
        >
            Annuler
        </button>

        <button 
            @click="handleSubmit"
            class="primary"
            :class="[
                loading ? 'loader' : '',
                !form.name.trim() || form.type == '' ? ' grayscale-100 pointer-events-none opacity-50' : ''
            ]"
            :disabled="loading || !form.name.trim() || form.type == ''"
        >
            {{ loading ? 'Création...' : 'Créer le salon' }}
        </button>

        </template>

    </Popup>

</template>

<script setup lang="ts">

import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { ref, reactive, nextTick, watch, computed } from 'vue';
import Popup from '@/components/Popup.vue';
import { useRoute, useRouter } from 'vue-router';
import { openedOrg, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import type { Thread } from '@/types/types';
import { useToast } from '@/composables/useToast';
import { useHerePermissions } from '@/composables/useHerePermissions';

const { canHere } = useHerePermissions();
import { generateThreadKey, encryptThreadKeyForMember, E2EEUnloked, privateKey } from '@/assets/utils/crypto';
import { resolveRecipientKey } from '@/assets/utils/keyTrust';
// FC4 §2 : pas d'enveloppe signée ici — l'id du salon (composant du contexte
// signé, thread:<id>) n'est attribué par le serveur qu'à la création,
// seulement connu une fois la réponse reçue. La première copie de ThreadKey
// reste donc non signée (creatorId seul, côté serveur) ; toute distribution
// ultérieure à ce même salon (nouveau membre, redistribution) la signe
// normalement, puisque l'id existe alors déjà — cf. OrgLayout.vue.

const route = useRoute();
const router = useRouter();
const isOpen = ref<boolean>(false);

const emit = defineEmits<{ (e: 'opened'): void }>();

// Ouvrable sans déclencheur (slot vide) : un menu déroulant ne doit pas
// héberger la pop-up, il se fermerait au premier clic dedans et la
// démonterait avec lui — cf. ThreadBarDropDown.vue.
const open = () => {
    isOpen.value = true;
    emit('opened');
};
defineExpose({ open });
const loading = ref<boolean>(false);
const nameInput = ref<HTMLInputElement | null>(null);
const toast = useToast();
const isHome = computed(()=> route.name == 'OrgHome' || route.name == 'OrgThreadHome');


const props = defineProps<{
    categoryId: string;
    index: number;
}>();


const form = reactive({
  name: '',
  type: 'text',
  isPrivate: false,
  accessMembersId: [] as string[],
  isReadOnly: false,
  writersId: [] as string[]
});

const availableMembers = computed(() => {
    let members: any[] = [];
    if (isHome.value) {
        members = openedOrg.value?.members || [];
    } else {
        const spaceId = route.params.spaceId as string;
        const space = openedOrg.value?.spaces?.find(s => s.id === spaceId);
        members = openedOrg.value?.members?.filter(m => space?.membersId.includes(m.userId)) || [];
    }
    return members.filter(m => m.user && m.user.id !== user.value?.id);
});

watch(isOpen, async (val) => {
  if (val) {
    await nextTick();
    nameInput.value?.focus();
  }
});

watch(() => form.type, (newType) => {
    if (newType === 'vocal') {
        form.isReadOnly = false;
        form.writersId = [];
    }
});

const closeModal = () => {
  isOpen.value = false;
  form.name = '';
  form.isPrivate = false;
  form.accessMembersId = [];
  form.isReadOnly = false;
  form.writersId = [];
};


const handleSubmit = async () => {
    if (!form.name.trim() || form.type == '') return;

    loading.value = true;

    try {

        const spaceId = route.params.spaceId as string;
        let encryptedKeysPayload: Array<{ userId: string; encryptedKey: string }> = [];

        // Tous les salons (texte ET vocal) doivent être E2EE : un salon vocal
        // créé sans ThreadKey ne pourrait plus jamais être chiffré, le
        // serveur n'ayant alors aucune clé à distribuer (cf. e2eeRequired
        // dans synco_api/src/routes/LiveKit.ts).
        {

            try {
                
                let members: any[] = [];
                
                if (isHome.value) {
                    members = openedOrg.value?.members?.map(m => m!.user!) || [];
                } else {
                    const space = openedOrg.value?.spaces?.find(s => s.id === spaceId);
                    members = openedOrg.value?.members?.filter(m => space?.membersId.includes(m.userId)).map(m => m!.user!) || [];
                }

                // Filtrer si le salon est privé
                if (form.isPrivate) {
                    members = members.filter(m => form.accessMembersId.includes(m.id) || m.id === user.value?.id);
                }
                
                // S'assurer que le membre courant est inclus avec sa publicKey à jour
                const currentUser = user.value;
                if (currentUser && !members.some(m => m.id === currentUser.id)) {
                    members = [...members, currentUser];
                }

                // Vérifier que le membre courant a une clé E2EE valide
                if (!currentUser?.publicKey || typeof currentUser.publicKey !== 'string' || !currentUser.publicKey.trim().startsWith('{')) {
                    throw new Error("Votre clé publique de chiffrement E2EE n'est pas configurée.");
                }
                
                // Vérifier que la clé privée est déchiffrée et disponible
                if (!E2EEUnloked.value) {
                    throw new Error("Votre session E2EE n'est pas déverrouillée. Veuillez entrer votre code PIN.");
                }
                
                // Vérifier que la clé privée existe
                if (!privateKey.value) {
                    throw new Error("Votre clé privée n'est pas chargée. Veuillez recharger la page ou réinitialiser votre PIN.");
                }

                const newThreadKey = await generateThreadKey();

                for (const member of members) 
                {
                    
                    if (member.publicKey && typeof member.publicKey === 'string' && member.publicKey.trim().startsWith('{')) 
                    {
                        // Clé épinglée (audit FC1) : un membre dont la clé a
                        // changé ne reçoit pas de copie, il est signalé.
                        let trustedKey: string;
                        try { trustedKey = await resolveRecipientKey(member.id, member.publicKey); }
                        catch { continue; }
                        const encryptedKey = await encryptThreadKeyForMember(newThreadKey, trustedKey);
                        encryptedKeysPayload.push({
                            userId: member.id,
                            encryptedKey: encryptedKey
                        });
                    }
                    else if (member.publicKey) 
                    {
                        console.warn(`[E2EE] Clé ignorée pour l'utilisateur ${member.id} (Format non-JWK ou pollué par Keycloak).`);
                    }
                }

                if (encryptedKeysPayload.length === 0) 
                {
                    throw new Error("Aucun membre du salon ne possède de clé de chiffrement E2EE valide.");
                }

            } catch (cryptoErr: any) {
                console.error('[E2EE] Erreur lors de la préparation des clés :', cryptoErr);
                toast.show(`Échec de la sécurité : ${cryptoErr.message || "Clés invalides."}`, 'error');
                loading.value = false;
                return;
            }
            
        }

        const payload = { 
            ...form, 
            index: props.index, 
            categoryId: props.categoryId,
            keys: encryptedKeysPayload
        };

        const res = await sfetch(`/api/threads/${isHome.value ? 'org' : 'space'}/${isHome.value ? route.params.orgId : spaceId}`, {
            method: 'POST',
            body: JSON.stringify(payload)
        }).then(res => res.json());

        if (res.error) 
        {
            toast.show('Une erreur est survenue lors de la création du salon.', 'error');
            console.error('Error on thread creation : ', res.error);
        } 
        else 
        {

            if (isHome.value) 
            {
                const thread: Thread = res;
                if (!openedOrg.value?.home?.threads?.find(t => t.id === thread.id)) {
                    openedOrg.value?.home?.threads?.push(thread);
                }
                await nextTick();
                router.push({ name: 'OrgThreadHome', params: { orgId: route.params.orgId, threadId: res.id } });
            } 
            else 
            {
                const thread: Thread = res;
                const space = openedOrg.value?.spaces?.find(s => s.id === route.params.spaceId);
                if (space && space.threads && !space.threads.find(t => t.id === thread.id)) {
                    space.threads.push(thread);
                }

                import('@/services/LocalSearchVectorDB').then(({ localSearchDB }) => {
                    localSearchDB.insertDocument({
                        id: thread.id,
                        workspaceId: spaceId,
                        type: 'THREAD',
                        textContent: thread.name,
                        vector: Array(384).fill(0)
                    });
                });

                await nextTick();
                router.push({ name: 'SpaceThreadView', params: { orgId: route.params.orgId, spaceId, threadId: res.id } });
            }

            toast.show('Salon créé avec succès.', 'success');

        }

        closeModal();

    } catch (err: any) {
        toast.show('Une erreur est survenue lors de la création du salon.', 'error');
        console.error('Error on thread creation : ', err);
    } finally {
        loading.value = false;
    }
    
};

</script>