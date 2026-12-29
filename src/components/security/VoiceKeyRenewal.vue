<template>
    <ConfirmDelete
        :show="!!room && canRenew"
        item-name=""
        title="Créer une nouvelle clé ?"
        :message="`Aucun membre n'a encore confirmé la clé du salon vocal « ${room?.thread.name ?? ''} » pour cet appareil. Avec une nouvelle clé, les membres actuels pourront de nouveau s'y appeler.`"
        extra-warning="Si un membre a déjà utilisé ce salon, il peut aussi le rejoindre avec une version à jour de Synco : la clé sera confirmée. Les personnes dont l'application n'est pas à jour devront la mettre à jour."
        button-text="Créer la clé"
        :loading="busy"
        @cancel="unprovenVoiceRoom = null"
        @confirm="renew"
    />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { openedOrg, user } from '@/assets/var';
import { rotateKey } from '@/assets/utils/keyRotation';
import { UnknownRecipientError } from '@/assets/utils/keyRecipients';
import { openThreadKeyForReading } from '@/assets/utils/threadKeys';
import { invalidateThreadKey, setCachedThreadKey } from '@/assets/utils/threadKeyCache';
import { usePermissions } from '@/composables/usePermissions';
import { useToast } from '@/composables/useToast';
import { joinVoiceThread, unprovenVoiceRoom } from '@/composables/useVoiceJoin';

// Un salon vocal n'a pas le bandeau « lecture seule » des salons texte : sans cette issue, un ancien salon vocal que
// personne n'a rejoint avant la mise à jour resterait fermé pour toujours.
const toast = useToast();
const { can } = usePermissions(computed(() => openedOrg.value?.id));
const room = unprovenVoiceRoom;
const busy = ref(false);
const canRenew = computed(() => {
    const me = user.value?.id;
    if (!room.value || !me) return false;
    return room.value.thread.ownerId === me || openedOrg.value?.ownerId === me || can('THREAD_MANAGE', room.value.spaceId);
});

watch(room, (r) => {
    if (!r || canRenew.value) return;
    toast.show(r.message, 'error');
    room.value = null;
});

const renew = async () => {
    const r = room.value;
    const selfId = user.value?.id;
    if (!r || !selfId || busy.value) return;
    busy.value = true;
    try {
        const { key, version } = await openThreadKeyForReading(r.thread.id, r.access);
        const next = await rotateKey('thread', r.thread.id, { key, version }, { selfId, manual: true });
        if (next.ownEncryptedKey) setCachedThreadKey(r.thread.id, next.ownEncryptedKey, next.key, next.version);
        else invalidateThreadKey(r.thread.id);
        room.value = null;
    } catch (e) {
        console.error('[E2EE] Nouvelle clé du salon vocal impossible :', e);
        room.value = null;
        toast.show(e instanceof UnknownRecipientError
            ? "Nouvelle clé non créée : un destinataire n'est pas dans la liste des membres. Prévenez un administrateur."
            : "La nouvelle clé n'a pas pu être créée. Réessayez.", 'error');
        return;
    } finally {
        busy.value = false;
    }
    await joinVoiceThread(r.thread, r.spaceId).catch(() => toast.show('Impossible de se connecter au salon', 'error'));
};
</script>
