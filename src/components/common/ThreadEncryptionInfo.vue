<template>
    <Popup :isOpen="open" @close="open = false">
        <template #title>Chiffrement de bout en bout</template>

        <div class="space-y-5 text-sm text-(--text2) leading-relaxed">

            <div class="flex items-start gap-3">
                <i class="bi bi-key-fill text-lg text-(--primary) mt-0.5 shrink-0" />
                <div>
                    <p class="text-(--text) font-semibold mb-1">Une clé propre à ce salon</p>
                    <p>
                        Ce salon a sa propre clé de chiffrement, distribuée à chaque membre
                        chiffrée individuellement avec sa propre clé publique : seuls les membres
                        du salon peuvent la reconstituer.
                    </p>
                </div>
            </div>

            <div class="flex items-start gap-3">
                <i class="bi" :class="thread?.type === 'text' ? 'bi-chat-left-text-fill text-lg text-(--primary) mt-0.5 shrink-0' : 'bi-mic-fill text-lg text-(--primary) mt-0.5 shrink-0'" />
                <div>
                    <p class="text-(--text) font-semibold mb-1">
                        {{ thread?.type === 'text' ? 'Vos messages' : 'Votre voix et votre image' }}
                    </p>
                    <p v-if="thread?.type === 'text'">
                        Chaque message est chiffré avec cette clé directement sur votre
                        appareil avant d'être envoyé. Le serveur ne stocke et ne relaie que du
                        contenu chiffré — il ne peut jamais le lire.
                    </p>
                    <p v-else>
                        Le son (et la vidéo) sont chiffrés directement sur votre appareil avec
                        cette même clé avant d'être envoyés. Le serveur qui relaie l'appel
                        entre les participants ne peut jamais le déchiffrer.
                    </p>
                </div>
            </div>

            <div class="flex items-start gap-3 pt-3 border-t border-(--border-color)">
                <i class="bi bi-hourglass-split text-lg text-(--text2) mt-0.5 shrink-0" />
                <div>
                    <p class="text-(--text) font-semibold mb-1">Historique conservé, contenu illisible</p>
                    <p>
                        Contrairement à un appel privé ou une session éphémère, ce salon garde
                        un historique — mais toujours sous forme chiffrée : même en cas d'accès
                        à la base de données, son contenu reste illisible sans les clés privées
                        des membres.
                    </p>
                </div>
            </div>

        </div>

    </Popup>
</template>

<script setup lang="ts">
// Explication du chiffrement de bout en bout d'un salon. Ouverte par le cadenas de l'en-tête des salons textuels
// (ThreadLayout.vue) et par l'entrée « Chiffrement » du menu ⋯ des salons vocaux (VoiceCallMenu.vue).
import Popup from '@/components/Popup.vue';
import type { Thread } from '@/types/types';

defineProps<{ thread: Thread | null | undefined }>();
const open = defineModel<boolean>('open', { default: false });
</script>
