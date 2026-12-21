<template>
    <li class="lk-row" :class="{ 'lk-row-dead': status.dead }">
        <div class="lk-grid">
            <!-- Fichier : type, nom, auteur, espace -->
            <div class="flex items-center gap-3 min-w-0">
                <span class="lk-fi" :class="fileKind.tone" :title="fileKind.label"><i class="bi" :class="fileKind.icon" /></span>
                <div class="min-w-0">
                    <p class="text-sm font-semibold text-(--text) truncate">{{ link.targetName ?? (link.folderId ? 'Dossier d\'un espace fermé' : 'Fichier d\'un espace fermé') }}</p>
                    <p class="mt-0.5 flex items-center gap-1.5 text-xs text-(--text2) min-w-0">
                        <img :src="link.createdBy.avatarUrl || defaultAvatar($p(link.createdBy.name))" alt="" class="w-4 h-4 rounded-full object-cover shrink-0" />
                        <span class="truncate">{{ link.createdById === meId ? 'Vous' : $p(firstName(link.createdBy.name)) }} · {{ spaceName }}</span>
                        <span v-if="!status.dead && link.staleCount > 0" class="lk-stale"><i class="bi bi-arrow-repeat" />{{ link.staleCount }} à mettre à jour</span>
                    </p>
                </div>
            </div>

            <!-- Accès : type en pastille, visages des destinataires -->
            <div class="flex items-center gap-2.5 min-w-0">
                <span class="lk-mode" :class="MODES[link.mode].tone"><i class="bi" :class="MODES[link.mode].icon" />{{ modeLabel }}</span>
                <span v-if="link.mode === 'USERS'" class="flex shrink-0">
                    <img
                        v-for="r in link.recipients.slice(0, 3)"
                        :key="r.userId"
                        :src="r.avatarUrl || defaultAvatar($p(r.name))"
                        :alt="$p(r.name)"
                        :title="$p(r.name)"
                        class="lk-face"
                    />
                    <span v-if="link.recipients.length > 3" class="lk-face lk-face-more">+{{ link.recipients.length - 3 }}</span>
                </span>
            </div>

            <!-- Téléchargements -->
            <div class="text-right">
                <p class="text-sm font-semibold text-(--text) tabular-nums">{{ link.downloadCount }}<span v-if="link.maxDownloads" class="text-xs font-normal text-(--text2)"> / {{ link.maxDownloads }}</span></p>
                <div v-if="link.maxDownloads" class="mt-1.5 ml-auto w-16 h-[3px] rounded-full bg-(--text)/10 overflow-hidden">
                    <div class="h-full bg-(--primary)" :style="{ width: `${Math.min(100, (link.downloadCount / link.maxDownloads) * 100)}%` }" />
                </div>
            </div>

            <!-- Expiration, ou l'état d'un lien terminé -->
            <div class="text-[13px] tabular-nums whitespace-nowrap">
                <template v-if="status.dead || status.capped">
                    <span class="lk-state" :class="status.tone">{{ status.label }}</span>
                    <span class="block mt-1 text-[11px] text-(--text2)">{{ status.when }}</span>
                </template>
                <template v-else>
                    <span :class="soon ? 'text-amber-500 font-semibold' : 'text-(--text)'">{{ relative(link.expiresAt) }}</span>
                    <span class="block mt-0.5 text-[11px] text-(--text2)">{{ shortDate(link.expiresAt) }}</span>
                </template>
            </div>

            <!-- Menu -->
            <div class="relative flex justify-end" data-link-menu>
                <button
                    type="button"
                    class="lk-kebab"
                    :class="{ 'lk-kebab-open': menuOpen }"
                    :aria-label="`Actions pour ${link.targetName ?? 'ce lien'}`"
                    :aria-expanded="menuOpen"
                    @click="emit('toggle-menu', $event)"
                >
                    <i class="bi bi-three-dots" />
                </button>
                <Transition name="lk-menu" :css="animationsEnabled">
                    <div v-if="menuOpen" class="lk-menu" :class="menuUp ? 'bottom-10 origin-bottom-right' : 'top-10 origin-top-right'" role="menu">
                        <template v-if="!status.dead">
                            <button type="button" role="menuitem" class="lk-it" :disabled="!canCopy" :title="canCopy ? undefined : 'Réservé aux membres de l\'espace du fichier'" @click="emit('copy')">
                                <i class="bi bi-copy" />Copier le lien
                            </button>
                            <button v-if="link.wrappedSecret && (link.staleCount > 0 || link.folderId)" type="button" role="menuitem" class="lk-it" @click="emit('sync')">
                                <i class="bi bi-arrow-repeat" />{{ link.folderId ? 'Synchroniser le dossier' : 'Mettre à jour' }}
                                <span v-if="link.staleCount" class="ml-auto text-[11px] text-(--text2)">{{ link.staleCount }} fichier{{ link.staleCount > 1 ? 's' : '' }}</span>
                            </button>
                            <button v-if="link.mode === 'USERS'" type="button" role="menuitem" class="lk-it" @click="emit('recipients')">
                                <i class="bi bi-people" />Gérer les destinataires
                            </button>
                        </template>
                        <button type="button" role="menuitem" class="lk-it" @click="emit('journal')">
                            <i class="bi bi-journal-text" />Journal des accès
                        </button>
                        <template v-if="!status.dead">
                            <p class="px-2.5 pt-2 pb-1 text-[11px] text-(--text2)">Prolonger</p>
                            <div class="flex gap-1 px-1.5 pb-1">
                                <button
                                    v-for="d in EXTENSIONS"
                                    :key="d"
                                    type="button"
                                    role="menuitem"
                                    class="lk-chip"
                                    :disabled="!canExtend(d)"
                                    :title="canExtend(d) ? `Jusqu'au ${shortDate(extended(d).toISOString())}` : 'Un lien dure 90 jours au plus après sa création'"
                                    @click="emit('extend', extended(d))"
                                >
                                    +{{ d }} j
                                </button>
                            </div>
                            <div class="h-px bg-(--border-color) mx-1 my-1.5" />
                            <button type="button" role="menuitem" class="lk-it lk-it-danger" @click="emit('revoke')">
                                <i class="bi bi-slash-circle" />Révoquer…
                            </button>
                        </template>
                    </div>
                </Transition>
            </div>
        </div>

        <!-- Destinataires (lien réservé à des utilisateurs Synco) -->
        <div v-if="recipientsOpen" class="lk-recipients">
            <div class="flex flex-wrap gap-1.5">
                <span v-for="r in link.recipients" :key="r.userId" class="inline-flex items-center gap-1.5 pl-1 pr-2 h-7 rounded-full border border-(--border-color) bg-(--bg) text-xs text-(--text)">
                    <img :src="r.avatarUrl || defaultAvatar($p(r.name))" alt="" class="w-5 h-5 rounded-full object-cover" />
                    {{ $p(r.name) }}
                    <button
                        v-if="link.recipients.length > 1"
                        type="button"
                        class="text-(--text2) hover:text-red-500 cursor-pointer"
                        :aria-label="`Retirer l'accès de ${$p(r.name)}`"
                        :title="`Retirer l'accès de ${$p(r.name)}`"
                        @click="emit('remove-recipient', r.userId, r.name)"
                    >
                        <i class="bi bi-x" />
                    </button>
                </span>
            </div>
            <template v-if="link.wrappedSecret">
                <RecipientPicker v-model="newRecipients" :org-id="orgId" :exclude="link.recipients.map(r => r.userId)" />
                <div class="flex justify-end gap-2">
                    <button type="button" class="default" @click="emit('recipients')">Fermer</button>
                    <button type="button" class="primary" :disabled="!newRecipients.length || busy" @click="emit('add-recipients', newRecipients); newRecipients = []">Donner l'accès</button>
                </div>
            </template>
            <p v-else class="text-xs text-(--text2)">Seuls les membres de l'espace du fichier peuvent ajouter des destinataires.</p>
        </div>
    </li>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import { openedOrg, user } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { formatRelativeTime } from '@/assets/utils/relativeTime';
import useMotion from '@/composables/useMotion';
import RecipientPicker from '@/components/shareLinks/RecipientPicker.vue';
import type { RecipientCandidate, ShareLinkMode, ShareLinkSummary } from '@/services/shareLinks/api';

const props = defineProps<{ link: ShareLinkSummary; orgId: string; menuOpen: boolean; menuUp: boolean; recipientsOpen: boolean; busy: boolean }>();
const emit = defineEmits<{
    'toggle-menu': [event: MouseEvent];
    copy: []; sync: []; journal: []; revoke: []; recipients: [];
    extend: [until: Date];
    'remove-recipient': [userId: string, name: string];
    'add-recipients': [recipients: RecipientCandidate[]];
}>();
const { animationsEnabled } = useMotion();

/** L'exposition en couleur : vert pour des comptes Synco, neutre pour un mot de passe, ambre pour public. */
const MODES: Record<ShareLinkMode, { label: string; icon: string; tone: string }> = {
    USERS: { label: 'Utilisateurs Synco', icon: 'bi-people-fill', tone: 'lk-mode-users' },
    PASSWORD: { label: 'Mot de passe', icon: 'bi-key-fill', tone: 'lk-mode-pass' },
    PUBLIC: { label: 'Public', icon: 'bi-globe2', tone: 'lk-mode-pub' },
};
/** 90 jours au plus après la création (updateLink dans l'API). */
const MAX_DAYS = 90;
const EXTENSIONS = [7, 30];
const DAY = 24 * 3600_000;

const meId = computed(() => user.value?.id);
const newRecipients = ref<RecipientCandidate[]>([]);
const firstName = (name: string) => name.split(/\s+/)[0] || name;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const relative = (iso: string) => formatRelativeTime(iso);

const modeLabel = computed(() => (props.link.mode === 'USERS'
    ? `${props.link.recipients.length} personne${props.link.recipients.length > 1 ? 's' : ''}`
    : MODES[props.link.mode].label));
const spaceName = computed(() => openedOrg.value?.spaces?.find(s => s.id === props.link.workspaceId)?.name ?? 'Espace');
const canCopy = computed(() => props.link.mode === 'USERS' || !!props.link.wrappedSecret);
const soon = computed(() => new Date(props.link.expiresAt).getTime() - Date.now() < 48 * 3600_000);

/** Type du fichier d'après son nom ; un nom illisible (espace fermé) prend le cadenas. */
const fileKind = computed(() => {
    const name = props.link.targetName;
    if (props.link.folderId) return { icon: 'bi-folder-fill', tone: 'lk-fi-dir', label: 'Dossier' };
    if (!name) return { icon: 'bi-lock-fill', tone: '', label: 'Espace dont vous n\'êtes pas membre' };
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'pdf') return { icon: 'bi-file-earmark-pdf', tone: 'lk-fi-pdf', label: 'PDF' };
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'svg'].includes(ext)) return { icon: 'bi-file-earmark-image', tone: 'lk-fi-img', label: 'Image' };
    if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return { icon: 'bi-file-earmark-spreadsheet', tone: 'lk-fi-xls', label: 'Tableur' };
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return { icon: 'bi-file-earmark-zip', tone: '', label: 'Archive' };
    if (['mp4', 'mov', 'webm', 'mkv'].includes(ext)) return { icon: 'bi-file-earmark-play', tone: 'lk-fi-img', label: 'Vidéo' };
    return { icon: 'bi-file-earmark', tone: '', label: 'Fichier' };
});

const status = computed(() => {
    const l = props.link;
    if (l.revokedAt) return { dead: true, capped: false, label: 'Révoqué', tone: 'lk-state-off', when: `le ${shortDate(l.revokedAt)}` };
    if (l.suspendedAt) return { dead: true, capped: false, label: 'Suspendu', tone: 'lk-state-bad', when: `le ${shortDate(l.suspendedAt)}` };
    if (new Date(l.expiresAt).getTime() <= Date.now()) return { dead: true, capped: false, label: 'Expiré', tone: 'lk-state-off', when: `le ${shortDate(l.expiresAt)}` };
    if (l.maxDownloads !== null && l.downloadCount >= l.maxDownloads) return { dead: false, capped: true, label: 'Limite atteinte', tone: 'lk-state-off', when: `expire ${relative(l.expiresAt)}` };
    return { dead: false, capped: false, label: 'Actif', tone: '', when: '' };
});

const extended = (days: number) => {
    const cap = new Date(props.link.createdAt).getTime() + MAX_DAYS * DAY;
    return new Date(Math.min(new Date(props.link.expiresAt).getTime() + days * DAY, cap));
};
/** Actif si la prolongation repousse vraiment l'expiration (la limite de 90 jours peut déjà être atteinte). */
const canExtend = (days: number) => extended(days).getTime() > new Date(props.link.expiresAt).getTime() + 60_000;
</script>

<style scoped>
.lk-row + .lk-row { border-top: 1px solid var(--border-color); }
.lk-row-dead .lk-grid > :not(:last-child) { opacity: 0.7; }
.lk-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem 1rem;
    align-items: center;
    min-height: 4rem;
    padding: 0.625rem 1.25rem;
}
@media (min-width: 900px) {
    .lk-grid { grid-template-columns: minmax(0, 2.3fr) minmax(0, 1.5fr) 6.5rem 7rem 2.5rem; }
}
@media (max-width: 899px) {
    .lk-grid > :nth-child(2), .lk-grid > :nth-child(3), .lk-grid > :nth-child(4) { grid-column: 1 / -1; }
    .lk-grid > :nth-child(3) { text-align: left; }
    .lk-grid > :nth-child(5) { grid-row: 1; grid-column: 2; }
}
.lk-fi { width: 2.375rem; height: 2.375rem; border-radius: 0.625rem; display: grid; place-items: center; font-size: 1.0625rem; flex-shrink: 0; background: var(--bg); border: 1px solid var(--border-color); color: var(--text2); }
.lk-fi-pdf { color: #ef4444; }
.lk-fi-img { color: #0ea5e9; }
.lk-fi-xls { color: #16a34a; }
.lk-fi-dir { color: #f59e0b; }
.lk-mode { display: inline-flex; align-items: center; gap: 0.375rem; height: 1.5rem; padding: 0 0.5625rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; white-space: nowrap; flex: none; }
.lk-mode-users { color: var(--primary); background: color-mix(in srgb, var(--primary) 13%, transparent); }
.lk-mode-pass { color: var(--text); background: color-mix(in srgb, var(--text) 5%, transparent); border: 1px solid var(--border-color); }
.lk-mode-pub { color: #d97706; background: rgb(245 158 11 / 0.14); }
.lk-face { width: 1.625rem; height: 1.625rem; border-radius: 999px; object-fit: cover; border: 2px solid var(--bg2); }
.lk-face + .lk-face { margin-left: -0.5rem; }
.lk-face-more { display: grid; place-items: center; font-size: 0.625rem; font-weight: 600; color: var(--text2); background: color-mix(in srgb, var(--text) 10%, var(--bg2)); }
.lk-stale { display: inline-flex; align-items: center; gap: 0.3125rem; flex: none; font-size: 0.6875rem; font-weight: 600; color: #d97706; background: rgb(245 158 11 / 0.12); padding: 0.0625rem 0.4375rem; border-radius: 999px; }
.lk-state { display: inline-flex; font-size: 0.6875rem; font-weight: 600; padding: 0.0625rem 0.5rem; border-radius: 999px; }
.lk-state-off { color: var(--text2); background: color-mix(in srgb, var(--text) 8%, transparent); }
.lk-state-bad { color: #ef4444; background: rgb(239 68 68 / 0.12); }
.lk-kebab { width: 2rem; height: 2rem; border-radius: 0.625rem; display: grid; place-items: center; color: var(--text2); cursor: pointer; transition: color 150ms, background-color 150ms; }
.lk-kebab:hover, .lk-kebab-open { color: var(--text); background: color-mix(in srgb, var(--text) 10%, transparent); }
.lk-menu {
    position: absolute;
    right: 0;
    z-index: 30;
    width: 15rem;
    padding: 0.375rem;
    border-radius: 0.875rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
    box-shadow: 0 18px 36px -10px rgba(0, 0, 0, 0.45);
}
.lk-it { width: 100%; display: flex; align-items: center; gap: 0.625rem; padding: 0.5rem 0.625rem; border-radius: 0.5rem; font-size: 0.8125rem; font-weight: 500; color: var(--text); text-align: left; cursor: pointer; }
.lk-it .bi { color: var(--text2); width: 1rem; text-align: center; }
.lk-it:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 5%, transparent); }
.lk-it:disabled { opacity: 0.45; cursor: not-allowed; }
.lk-it-danger, .lk-it-danger .bi { color: #ef4444; }
.lk-it-danger:hover { background: rgb(239 68 68 / 0.1) !important; }
.lk-chip { flex: 1; height: 1.75rem; border-radius: 0.5rem; font-size: 0.75rem; font-weight: 600; color: var(--text); border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 4%, transparent); cursor: pointer; }
.lk-chip:hover:not(:disabled) { background: color-mix(in srgb, var(--primary) 12%, transparent); border-color: color-mix(in srgb, var(--primary) 40%, transparent); }
.lk-chip:disabled { opacity: 0.4; cursor: not-allowed; }
.lk-recipients { display: flex; flex-direction: column; gap: 0.75rem; margin: 0 1.25rem 0.875rem 4.375rem; padding: 0.875rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); }
@media (max-width: 899px) { .lk-recipients { margin-left: 1.25rem; } }
/* Ouverture du menu : même mouvement que celui des Membres. */
.lk-menu-enter-active { transition: opacity 160ms ease-out, transform 260ms cubic-bezier(0.34, 1.45, 0.64, 1); }
.lk-menu-leave-active { transition: opacity 120ms ease-out, transform 140ms ease-out; }
.lk-menu-enter-from, .lk-menu-leave-to { opacity: 0; transform: scale(0.92); }
</style>
