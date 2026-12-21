<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl space-y-6">

                <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                        <h1 class="text-2xl font-bold text-(--text)">Invitations</h1>
                        <p class="mt-2 text-sm text-(--text2)">Faites entrer de nouvelles personnes dans {{ openedOrg?.name || "l'organisation" }}.</p>
                    </div>
                    <!-- Places : mêmes chiffres que la page Membres (membres + invitations par e-mail en attente). -->
                    <div v-if="showSeats" class="flex flex-col sm:items-end gap-2 text-[13px] text-(--text2) sm:min-w-60" role="status">
                        <span :class="{ 'text-red-500 font-medium': orgFull }">
                            <template v-if="orgFull">Complet : {{ fmt(seatLimit) }} places prises</template>
                            <template v-else><b class="text-base font-bold text-(--text) tabular-nums">{{ fmt(freeSeats) }}</b> place{{ freeSeats > 1 ? 's' : '' }} libre{{ freeSeats > 1 ? 's' : '' }} sur {{ fmt(seatLimit) }}</template>
                        </span>
                        <div
                            class="h-2 w-full sm:w-60 rounded-full bg-(--text)/10 flex overflow-hidden"
                            role="img"
                            :aria-label="`${memberCount} membres et ${pendingSeats} invitations en attente sur ${seatLimit} places`"
                        >
                            <span class="h-full bg-(--primary)" :style="{ width: pct(memberCount) }" />
                            <span class="h-full bg-(--primary)/35" :style="{ width: pct(pendingSeats) }" />
                        </div>
                    </div>
                </div>

                <p v-if="orgFull" class="rounded-2xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-(--text)" role="status">
                    {{ memberLimitMessage(seatLimit) }}
                </p>

                <!-- ============ Par e-mail ============ -->
                <section data-setting="members-email-invites" class="invites-card">
                    <header class="invites-card-header">
                        Inviter par e-mail
                        <span class="text-xs font-normal text-(--text2)">valable 7 jours · réserve une place</span>
                    </header>

                    <div class="px-5 py-4 space-y-3">
                        <!-- Plusieurs adresses : une puce par adresse, ajoutée à la virgule, à l'espace, à Entrée ou au collage. -->
                        <div
                            class="mail-field"
                            :class="{ 'opacity-60': orgFull }"
                            @click="emailInput?.focus()"
                        >
                            <span
                                v-for="(chip, i) in emailChips"
                                :key="chip.email"
                                class="mail-chip"
                                :class="{ 'mail-chip-bad': !chip.valid }"
                                :title="chip.valid ? undefined : 'Adresse e-mail invalide'"
                            >
                                {{ chip.email }}
                                <button
                                    type="button"
                                    class="mail-chip-x"
                                    :aria-label="`Retirer ${chip.email}`"
                                    @click.stop="emailChips.splice(i, 1)"
                                >
                                    <i class="bi bi-x" />
                                </button>
                            </span>
                            <label for="invite-email" class="sr-only">Adresses e-mail à inviter</label>
                            <input
                                id="invite-email"
                                ref="emailInput"
                                v-model="emailDraft"
                                type="text"
                                inputmode="email"
                                autocomplete="off"
                                :placeholder="emailChips.length ? 'Une autre adresse…' : 'adresse@exemple.fr'"
                                :disabled="orgFull"
                                class="flex-1 min-w-40 h-8 bg-transparent border-none outline-none text-sm text-(--text) placeholder:text-(--text2)"
                                aria-describedby="invite-email-hint"
                                @keydown="onEmailKeydown"
                                @paste="onEmailPaste"
                                @blur="commitDraft()"
                            />
                        </div>
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <p id="invite-email-hint" class="text-xs text-(--text2)">
                                <template v-if="invalidCount">{{ invalidCount }} adresse{{ invalidCount > 1 ? 's' : '' }} invalide{{ invalidCount > 1 ? 's' : '' }}, en rouge : corrigez-la{{ invalidCount > 1 ? 's' : '' }} ou retirez-la{{ invalidCount > 1 ? 's' : '' }}.</template>
                                <template v-else>Plusieurs adresses : séparez-les par une virgule ou un retour à la ligne, {{ MAX_EMAILS }} au plus.</template>
                            </p>
                            <button
                                type="button"
                                class="primary flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                :disabled="!canSend"
                                :title="orgFull ? memberLimitMessage(seatLimit) : undefined"
                                @click="sendEmailInvites()"
                            >
                                <i class="bi" :class="sendingEmails ? 'bi-arrow-repeat animate-spin' : 'bi-send'" />
                                {{ sendLabel }}
                            </button>
                        </div>
                    </div>

                    <div class="invites-subhead">
                        <span class="tabular-nums">En attente · {{ fmt(emailInvites.length) }}</span>
                        <div v-if="emailInvites.length > 5" class="relative w-full sm:w-60">
                            <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs" />
                            <label for="invite-email-search" class="sr-only">Rechercher une adresse</label>
                            <input
                                id="invite-email-search"
                                v-model="emailSearch"
                                type="search"
                                placeholder="Rechercher une adresse"
                                class="w-full h-8 bg-(--bg) border border-(--border-color) rounded-xl pl-8 pr-3 text-xs text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)"
                            />
                        </div>
                    </div>

                    <ul v-if="visibleEmails.length">
                        <li v-for="inv in visibleEmails" :key="inv.id" class="invite-row invite-row-mail">
                            <div class="min-w-0">
                                <p class="flex items-center gap-2 text-sm font-semibold text-(--text) min-w-0"><span class="truncate">{{ inv.email }}</span><DevId :id="inv.id" /></p>
                                <p class="mt-0.5 text-xs text-(--text2) truncate">
                                    Envoyée{{ creatorName(inv) ? ` par ${creatorName(inv)}` : '' }}, {{ formatRelativeTime(inv.createdAt) }}
                                </p>
                            </div>
                            <span class="text-[13px] tabular-nums whitespace-nowrap" :class="expiryClass(inv)">{{ expiryLabel(inv) }}</span>
                            <div class="flex items-center justify-end gap-1.5">
                                <button
                                    type="button"
                                    class="default flex items-center gap-1.5 px-3 h-8 rounded-[10px] text-[13px] font-medium disabled:opacity-50"
                                    :disabled="sendingEmails || resending === inv.email"
                                    :title="`Envoyer une nouvelle invitation à ${inv.email}, valable 7 jours`"
                                    @click="resend(inv.email)"
                                >
                                    <i class="bi bi-arrow-repeat" :class="{ 'animate-spin': resending === inv.email }" />
                                    Renvoyer
                                </button>
                                <button
                                    type="button"
                                    class="icon-btn"
                                    :aria-label="`Révoquer l'invitation de ${inv.email}`"
                                    title="Révoquer l'invitation"
                                    @click="askRevoke(inv)"
                                >
                                    <i class="bi bi-trash" />
                                </button>
                            </div>
                        </li>
                    </ul>
                    <p v-else class="px-5 py-6 text-center text-sm text-(--text2) border-t border-(--border-color)">
                        {{ !loaded ? 'Chargement…' : emailSearch.trim() ? 'Aucune invitation ne correspond à cette recherche.' : 'Aucune invitation par e-mail en attente.' }}
                    </p>

                    <!-- Une page à la fois : une grande organisation peut avoir des centaines d'invitations en attente. -->
                    <div v-if="hiddenEmails > 0" class="px-5 py-3 border-t border-(--border-color) flex items-center justify-between gap-4 text-[13px] text-(--text2)">
                        <span class="tabular-nums">{{ fmt(visibleEmails.length) }} sur {{ fmt(filteredEmails.length) }}</span>
                        <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium" @click="emailPage += PAGE_SIZE">
                            Afficher {{ fmt(Math.min(PAGE_SIZE, hiddenEmails)) }} de plus
                        </button>
                    </div>
                </section>

                <!-- ============ Liens ============ -->
                <section data-setting="members-invite-links" class="invites-card">
                    <header class="invites-card-header">
                        Liens d'invitation
                        <span class="text-xs font-normal text-(--text2) tabular-nums">
                            quiconque a le lien peut entrer<template v-if="activeLinkCount"> · {{ fmt(activeLinkCount) }} actif{{ activeLinkCount > 1 ? 's' : '' }}</template>
                        </span>
                    </header>

                    <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-2">
                        <SelectMenu id="invite-link-duration" v-model="linkHours" :options="DURATIONS" prefix="Valable" aria-label="Durée de validité du lien" />
                        <SelectMenu id="invite-link-uses" v-model="linkUses" :options="USES" aria-label="Nombre de personnes qui peuvent utiliser le lien" />
                        <span class="flex-1" />
                        <button
                            type="button"
                            class="default flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                            :disabled="creatingLink || orgFull"
                            :title="orgFull ? memberLimitMessage(seatLimit) : 'Un lien ne prend une place qu\'à l\'arrivée de chaque personne'"
                            @click="createInviteLink()"
                        >
                            <i class="bi" :class="creatingLink ? 'bi-arrow-repeat animate-spin' : 'bi-link-45deg'" />
                            Créer un lien
                        </button>
                    </div>

                    <!-- Le lien complet ne s'affiche qu'à sa création : c'est la clé d'entrée. Ensuite, « Copier » sur sa ligne suffit. -->
                    <div v-if="newLink" class="mx-5 mb-4 rounded-xl border border-(--border-color) bg-(--bg) p-4 space-y-3" role="status">
                        <div class="flex items-start justify-between gap-4">
                            <div class="min-w-0">
                                <p class="flex items-center gap-2 text-sm font-semibold text-(--text)">
                                    <i class="bi bi-check-circle-fill text-(--primary)" aria-hidden="true" />
                                    Lien créé
                                </p>
                                <p class="mt-1 text-xs text-(--text2)">{{ newLink.summary }}. Vous pourrez le recopier depuis la liste.</p>
                            </div>
                            <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium shrink-0" @click="newLink = null">
                                Terminé
                            </button>
                        </div>
                        <div class="flex flex-col sm:flex-row gap-2">
                            <label for="invite-new-link" class="sr-only">Lien d'invitation</label>
                            <input
                                id="invite-new-link"
                                :value="newLink.url"
                                readonly
                                class="flex-1 min-w-0 h-9 rounded-xl border border-(--border-color) bg-(--bg2) px-3 text-[13px] text-(--text) focus:outline-none focus:border-(--primary)"
                                @focus="($event.target as HTMLInputElement).select()"
                            />
                            <button type="button" class="primary flex items-center justify-center gap-2 whitespace-nowrap" @click="copy(newLink.url, 'new')">
                                <i class="bi" :class="copiedKey === 'new' ? 'bi-check-lg' : 'bi-copy'" />
                                {{ copiedKey === 'new' ? 'Copié' : 'Copier le lien' }}
                            </button>
                        </div>
                    </div>

                    <div v-if="links.length" class="invite-grid invite-head hidden sm:grid" aria-hidden="true">
                        <span>Lien</span>
                        <span>Utilisations</span>
                        <span>Expiration</span>
                        <span />
                    </div>
                    <ul v-if="visibleLinks.length">
                        <li v-for="link in visibleLinks" :key="link.id" class="invite-grid invite-row">
                            <div class="min-w-0">
                                <p class="flex items-center gap-2 text-sm font-semibold text-(--text)">
                                    <span class="truncate">{{ creatorName(link) ? `Lien de ${creatorName(link)}` : "Lien d'invitation" }}</span>
                                    <span v-if="isExhausted(link)" class="state-pill">Épuisé</span>
                                    <DevId :id="link.id" />
                                    <DevId :id="link.code" label="code" full />
                                </p>
                                <p class="mt-0.5 text-xs text-(--text2)">Créé {{ formatRelativeTime(link.createdAt) }}</p>
                            </div>
                            <div class="flex flex-col gap-1.5 text-[13px] tabular-nums">
                                <span>
                                    <b class="font-semibold text-(--text)">{{ fmt(link.uses) }}</b>
                                    <span class="text-(--text2)"> / {{ link.maxUses ? fmt(link.maxUses) : 'sans limite' }}</span>
                                </span>
                                <span v-if="link.maxUses" class="h-[3px] rounded-full bg-(--text)/10 overflow-hidden">
                                    <span class="block h-full bg-(--primary)" :style="{ width: `${Math.min(100, (link.uses / link.maxUses) * 100)}%` }" />
                                </span>
                            </div>
                            <span class="text-[13px] tabular-nums whitespace-nowrap" :class="isExhausted(link) ? 'text-(--text2)' : expiryClass(link)">
                                {{ isExhausted(link) ? '—' : expiryLabel(link) }}
                            </span>
                            <div class="flex items-center justify-end gap-1.5">
                                <button
                                    v-if="!isExhausted(link) && !isExpired(link)"
                                    type="button"
                                    class="default flex items-center gap-1.5 px-3 h-8 rounded-[10px] text-[13px] font-medium"
                                    title="Copier le lien complet"
                                    @click="copy(inviteUrl(link.code), link.id)"
                                >
                                    <i class="bi" :class="copiedKey === link.id ? 'bi-check-lg' : 'bi-copy'" />
                                    {{ copiedKey === link.id ? 'Copié' : 'Copier' }}
                                </button>
                                <button
                                    type="button"
                                    class="icon-btn"
                                    :aria-label="`Révoquer ${creatorName(link) ? `le lien de ${creatorName(link)}` : 'ce lien'}`"
                                    title="Révoquer le lien"
                                    @click="askRevoke(link)"
                                >
                                    <i class="bi bi-trash" />
                                </button>
                            </div>
                        </li>
                    </ul>
                    <p v-else class="px-5 py-6 text-center text-sm text-(--text2) border-t border-(--border-color)">
                        {{ loaded ? "Aucun lien d'invitation. Choisissez une durée et un nombre de personnes, puis créez-en un." : 'Chargement…' }}
                    </p>

                    <div v-if="hiddenLinks > 0" class="px-5 py-3 border-t border-(--border-color) flex items-center justify-between gap-4 text-[13px] text-(--text2)">
                        <span class="tabular-nums">{{ fmt(visibleLinks.length) }} sur {{ fmt(links.length) }}</span>
                        <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium" @click="linkPage += PAGE_SIZE">
                            Afficher {{ fmt(Math.min(PAGE_SIZE, hiddenLinks)) }} de plus
                        </button>
                    </div>
                </section>

            </div>
        </main>

        <ConfirmDelete
            :show="revokeTarget !== null"
            :item-name="revokeTarget?.label ?? ''"
            :title="revokeTarget?.email ? `Révoquer l'invitation de ${revokeTarget.email} ?` : 'Révoquer ce lien ?'"
            :message="revokeTarget?.email
                ? `Le lien reçu par ${revokeTarget.email} ne fonctionnera plus et sa place se libère. Vous pourrez l'inviter de nouveau.`
                : 'Plus personne ne pourra entrer avec ce lien. Les personnes déjà entrées restent membres.'"
            button-text="Révoquer"
            @cancel="revokeTarget = null"
            @confirm="revoke"
        />

    </div>
</template>

<script lang="ts" setup>
import DevId from '@/components/common/DevId.vue';

import { ref, computed, watch, onMounted } from 'vue';
import { openedOrg } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import { formatRelativeTime } from '@/assets/utils/relativeTime';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SelectMenu, { type SelectMenuOption } from '@/components/common/SelectMenu.vue';
import { useToast } from '@/composables/useToast';
import { usePermissions } from '@/composables/usePermissions';
import { getMemberLimit, isMemberLimitError, memberLimitMessage } from '@/config/orgLimits';
import useSettingsItem from '@/composables/useSettingsItem';

/** Une invitation (OrgInvite) : lien réutilisable si `email` est nul, invitation nominative sinon. */
interface Invite {
    id: string;
    code: string;
    email: string | null;
    creatorId: string;
    uses: number;
    maxUses: number | null;
    expiresAt: string | null;
    createdAt: string;
}

const toast = useToast();
// Même règle que $p (main.ts) : en mode confidentialité, l'initiale seule. Utilisée aussi hors gabarit (confirmation).
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const $p = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);
const orgId = computed(() => openedOrg.value?.id);
const { can } = usePermissions(orgId);

const fmt = (n: number) => n.toLocaleString('fr-FR');
const PAGE_SIZE = 50;
/** Même plafond que l'outil Synco AI send_org_invite_email. */
const MAX_EMAILS = 20;
/** L'API accepte de 1 h à 30 jours (CreateInviteSchema), 7 jours par défaut. */
const DURATIONS: SelectMenuOption<number>[] = [
    { value: 1, label: '1 heure' },
    { value: 24, label: '24 heures' },
    { value: 24 * 7, label: '7 jours' },
    { value: 24 * 30, label: '30 jours' },
];
/** 0 = sans limite (maxUses nul côté API). */
const USES: SelectMenuOption<number>[] = [
    { value: 1, label: "Jusqu'à 1 personne" },
    { value: 5, label: "Jusqu'à 5 personnes" },
    { value: 10, label: "Jusqu'à 10 personnes" },
    { value: 25, label: "Jusqu'à 25 personnes" },
    { value: 0, label: 'Sans limite de personnes' },
];

// ---------- Liste ----------

const invites = ref<Invite[]>([]);
const loaded = ref(false);

onMounted(async () => {
    try {
        const res = await sfetch(`/api/orgs/users/inviteLink/${orgId.value}`);
        if (res.ok) invites.value = (await res.json()) || [];
    } catch (err) {
        console.error('Erreur chargement invitations', err);
    } finally {
        loaded.value = true;
    }
});

const isExpired = (inv: Invite) => !!inv.expiresAt && new Date(inv.expiresAt).getTime() < Date.now();
const isExhausted = (inv: Invite) => inv.maxUses !== null && inv.uses >= inv.maxUses;
const expiryLabel = (inv: Invite) => !inv.expiresAt ? "N'expire pas" : isExpired(inv) ? 'Expirée' : `Expire ${formatRelativeTime(inv.expiresAt)}`;
/** Orange à moins de 24 h, pour penser à renvoyer ; rouge une fois expirée (la purge horaire la retire ensuite). */
const expiryClass = (inv: Invite) => {
    if (!inv.expiresAt) return 'text-(--text2)';
    const left = new Date(inv.expiresAt).getTime() - Date.now();
    return left < 0 ? 'text-red-500' : left < 24 * 3600_000 ? 'text-amber-500' : 'text-(--text2)';
};

/** Le créateur se retrouve parmi les membres ; '' s'il a quitté l'organisation. */
const creatorName = (inv: Invite) => {
    const name = openedOrg.value?.members?.find(m => m.userId === inv.creatorId)?.user?.name;
    return name ? $p(name) : '';
};

const emailInvites = computed(() => invites.value.filter(i => !!i.email));
const links = computed(() => invites.value.filter(i => !i.email));
const activeLinkCount = computed(() => links.value.filter(l => !isExhausted(l) && !isExpired(l)).length);

const emailSearch = ref('');
const emailPage = ref(PAGE_SIZE);
watch(emailSearch, () => { emailPage.value = PAGE_SIZE; });
const filteredEmails = computed(() => {
    const q = emailSearch.value.trim().toLowerCase();
    return q ? emailInvites.value.filter(i => i.email!.toLowerCase().includes(q)) : emailInvites.value;
});
const visibleEmails = computed(() => filteredEmails.value.slice(0, emailPage.value));
const hiddenEmails = computed(() => Math.max(0, filteredEmails.value.length - emailPage.value));

const linkPage = ref(PAGE_SIZE);
const visibleLinks = computed(() => links.value.slice(0, linkPage.value));
const hiddenLinks = computed(() => Math.max(0, links.value.length - linkPage.value));

// ---------- Places ----------

// Mêmes règles que la page Membres : la plus basse des deux limites ; une invitation par e-mail en attente prend une
// place, un lien n'en prend qu'à l'arrivée. pendingInviteCount est null pour qui ne gère pas les membres.
const memberCount = computed(() => openedOrg.value?.members?.length ?? openedOrg.value?.stats?.memberCount ?? 0);
const pendingSeats = computed(() => loaded.value
    ? emailInvites.value.filter(i => !isExpired(i) && !isExhausted(i)).length
    : (openedOrg.value?.stats?.pendingInviteCount ?? 0));
const showSeats = computed(() => can('ORG_MEMBERS') && openedOrg.value?.stats?.pendingInviteCount != null);
const seatLimit = computed(() => {
    const max = openedOrg.value?.maxUsers;
    const orgLimit = getMemberLimit(openedOrg.value);
    return typeof max === 'number' && max > 0 ? Math.min(max, orgLimit) : orgLimit;
});
const freeSeats = computed(() => Math.max(0, seatLimit.value - memberCount.value - pendingSeats.value));
const orgFull = computed(() => showSeats.value && freeSeats.value === 0);
const pct = (n: number) => `${Math.min(100, (n / Math.max(1, seatLimit.value)) * 100)}%`;

// ---------- Saisie des adresses ----------

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const emailInput = ref<HTMLInputElement | null>(null);
const emailDraft = ref('');
const emailChips = ref<{ email: string; valid: boolean }[]>([]);

const addEmails = (raw: string) => {
    const parts = raw.split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
    for (const email of parts) {
        if (emailChips.value.some(c => c.email === email)) continue;
        if (emailChips.value.length >= MAX_EMAILS) {
            toast.show(`${MAX_EMAILS} adresses au plus par envoi.`, 'error');
            break;
        }
        emailChips.value.push({ email, valid: EMAIL_RE.test(email) });
    }
};
const commitDraft = () => {
    if (!emailDraft.value.trim()) return;
    addEmails(emailDraft.value);
    emailDraft.value = '';
};
const onEmailKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        // Entrée sur un champ vide envoie ; sinon elle valide l'adresse en cours.
        if (!emailDraft.value.trim()) void sendEmailInvites();
        else commitDraft();
    } else if (e.key === ',' || e.key === ';' || e.key === ' ') {
        e.preventDefault();
        commitDraft();
    } else if (e.key === 'Backspace' && !emailDraft.value && emailChips.value.length) {
        emailDraft.value = emailChips.value.pop()!.email;
    }
};
const onEmailPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!/[\s,;]/.test(text.trim())) return;
    e.preventDefault();
    addEmails(emailDraft.value + text);
    emailDraft.value = '';
};

const validEmails = computed(() => {
    const draft = emailDraft.value.trim().toLowerCase();
    const list = emailChips.value.filter(c => c.valid).map(c => c.email);
    return draft && EMAIL_RE.test(draft) && !list.includes(draft) ? [...list, draft] : list;
});
const invalidCount = computed(() => emailChips.value.filter(c => !c.valid).length);
const sendingEmails = ref(false);
const canSend = computed(() => validEmails.value.length > 0 && invalidCount.value === 0 && !sendingEmails.value && !orgFull.value);
const sendLabel = computed(() => {
    const n = validEmails.value.length;
    return n > 1 ? `Envoyer ${n} invitations` : "Envoyer l'invitation";
});

// ---------- Envoi par e-mail ----------

type SendResult = 'sent' | 'undelivered' | 'limit' | 'failed';

/** Une adresse : l'API remplace toute invitation en attente pour elle (renvoi) ; 502 = créée mais e-mail non parti. */
const sendOne = async (email: string): Promise<{ result: SendResult; error?: string }> => {
    try {
        const res = await sfetch('/api/orgs/users/inviteLink/email', {
            method: 'POST',
            body: JSON.stringify({ organizationId: orgId.value, email }),
        });
        const data = await res.json().catch(() => ({}));
        if (isMemberLimitError(data)) return { result: 'limit' };
        const invite: Invite | undefined = res.ok ? data : data.invite;
        if (invite) {
            invites.value = [invite, ...invites.value.filter(i => i.email?.toLowerCase() !== email)];
        }
        if (res.ok) return { result: 'sent' };
        return { result: invite ? 'undelivered' : 'failed', error: data.error };
    } catch {
        return { result: 'failed', error: 'Erreur de connexion.' };
    }
};

const sendEmailInvites = async () => {
    commitDraft();
    if (!canSend.value) return;
    const emails = emailChips.value.filter(c => c.valid).map(c => c.email);
    sendingEmails.value = true;
    const sent: string[] = [];
    const undelivered: string[] = [];
    let firstError = '';
    let limitHit = false;
    try {
        for (const email of emails) {
            const { result, error } = await sendOne(email);
            if (result === 'limit') { limitHit = true; break; }
            if (result === 'sent') sent.push(email);
            else if (result === 'undelivered') undelivered.push(email);
            else firstError ||= `${email} : ${error || "l'invitation n'a pas pu être créée."}`;
        }
    } finally {
        sendingEmails.value = false;
    }
    // On ne garde dans le champ que les adresses qui n'ont pas été traitées.
    const done = new Set([...sent, ...undelivered]);
    emailChips.value = emailChips.value.filter(c => !done.has(c.email));

    if (sent.length) toast.show(sent.length === 1 ? `Invitation envoyée à ${sent[0]}.` : `${sent.length} invitations envoyées.`, 'success');
    if (undelivered.length) toast.show(`Invitation créée, mais l'e-mail n'est pas parti pour ${undelivered.join(', ')}. Utilisez « Renvoyer ».`, 'error', 6000);
    if (limitHit) toast.show(memberLimitMessage(seatLimit.value), 'error', 6000);
    if (firstError) toast.show(firstError, 'error', 6000);
};

const resending = ref<string | null>(null);
const resend = async (email: string | null) => {
    if (!email) return;
    resending.value = email;
    const { result, error } = await sendOne(email.toLowerCase());
    resending.value = null;
    if (result === 'sent') toast.show(`Nouvelle invitation envoyée à ${email}.`, 'success');
    else if (result === 'limit') toast.show(memberLimitMessage(seatLimit.value), 'error', 6000);
    else toast.show(error || "L'invitation n'a pas pu être renvoyée.", 'error');
};

// ---------- Liens ----------

const linkHours = ref(24 * 7);
const linkUses = ref(10);
const creatingLink = ref(false);
const newLink = ref<{ url: string; code: string; summary: string } | null>(null);
const inviteUrl = (code: string) => `${window.location.origin}/invite/${code}`;

const createInviteLink = async () => {
    creatingLink.value = true;
    try {
        const res = await sfetch('/api/orgs/users/inviteLink/create', {
            method: 'POST',
            body: JSON.stringify({
                organizationId: orgId.value,
                maxUses: linkUses.value > 0 ? linkUses.value : null,
                expiresInHours: linkHours.value,
            }),
        });
        const invite = await res.json().catch(() => ({}));
        if (isMemberLimitError(invite)) {
            toast.show(memberLimitMessage(invite.limit ?? seatLimit.value), 'error', 6000);
            return;
        }
        if (!res.ok || !invite.code) {
            toast.show(invite.error || "Le lien n'a pas pu être créé.", 'error');
            return;
        }
        invites.value = [invite, ...invites.value];
        const duration = DURATIONS.find(d => d.value === linkHours.value)?.label ?? `${linkHours.value} heures`;
        newLink.value = {
            url: inviteUrl(invite.code),
            code: invite.code,
            summary: `Valable ${duration}, ${linkUses.value > 0 ? `jusqu'à ${linkUses.value} personne${linkUses.value > 1 ? 's' : ''}` : 'sans limite de personnes'}`,
        };
    } catch {
        toast.show('Erreur de connexion.', 'error');
    } finally {
        creatingLink.value = false;
    }
};

const copiedKey = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
const copy = async (text: string, key: string) => {
    try {
        await navigator.clipboard.writeText(text);
        copiedKey.value = key;
        clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => { copiedKey.value = null; }, 2000);
    } catch {
        toast.show("Le lien n'a pas pu être copié. Sélectionnez-le et copiez-le à la main.", 'error');
    }
};

// ---------- Révocation ----------

const revokeTarget = ref<{ code: string; email: string | null; label: string } | null>(null);
const askRevoke = (inv: Invite) => {
    const label = inv.email ?? (creatorName(inv) ? `le lien de ${creatorName(inv)}` : "ce lien d'invitation");
    revokeTarget.value = { code: inv.code, email: inv.email, label };
};
const revoke = async () => {
    const target = revokeTarget.value;
    revokeTarget.value = null;
    if (!target) return;
    try {
        const res = await sfetch(`/api/orgs/users/inviteLink/${target.code}`, { method: 'DELETE' });
        if (!res.ok) {
            toast.show(target.email ? "L'invitation n'a pas pu être révoquée." : "Le lien n'a pas pu être révoqué.", 'error');
            return;
        }
        invites.value = invites.value.filter(i => i.code !== target.code);
        if (newLink.value?.code === target.code) newLink.value = null;
        toast.show(target.email ? `Invitation de ${target.email} révoquée.` : 'Lien révoqué.', 'success');
    } catch {
        toast.show('Erreur de connexion.', 'error');
    }
};
</script>

<style scoped>
/* Même surface que les cartes du Profil, des Modules et des Membres (dash-card de l'accueil). */
.invites-card {
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    background: var(--bg2);
    overflow: hidden;
}
.invites-card-header {
    min-height: 3rem;
    padding: 0.5rem 1.25rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    border-bottom: 1px solid var(--border-color);
    font-size: 0.875rem;
    font-weight: 600;
}
.invites-subhead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    min-height: 2.75rem;
    padding: 0.375rem 1.25rem;
    border-top: 1px solid var(--border-color);
    font-size: 0.75rem;
    color: var(--text2);
}
.mail-field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
    min-height: 2.75rem;
    padding: 0.375rem 0.5rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
    cursor: text;
    transition: border-color 150ms, box-shadow 150ms;
}
.mail-field:focus-within {
    border-color: var(--primary);
    box-shadow: 0 0 0 1px var(--primary);
}
.mail-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    height: 1.75rem;
    padding: 0 0.25rem 0 0.625rem;
    border-radius: 0.5rem;
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
    font-size: 0.8125rem;
    font-weight: 500;
    white-space: nowrap;
    max-width: 100%;
}
.mail-chip-bad {
    color: #ef4444;
    border-color: rgb(239 68 68 / 0.5);
}
.mail-chip-x {
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 0.375rem;
    display: grid;
    place-items: center;
    color: var(--text2);
    cursor: pointer;
}
.mail-chip-x:hover { color: var(--text); background: color-mix(in srgb, var(--text) 10%, transparent); }
.invite-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem 1rem;
    align-items: center;
    padding: 0 1.25rem;
}
@media (min-width: 640px) {
    .invite-grid { grid-template-columns: minmax(0, 1fr) 9rem 8.5rem 9.5rem; }
}
.invite-head {
    padding-top: 0.625rem;
    padding-bottom: 0.625rem;
    font-size: 0.75rem;
    color: var(--text2);
    border-top: 1px solid var(--border-color);
}
.invite-row {
    min-height: 3.75rem;
    padding-top: 0.75rem;
    padding-bottom: 0.75rem;
    border-top: 1px solid var(--border-color);
}
.invite-row-mail {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem 1rem;
    align-items: center;
    padding-left: 1.25rem;
    padding-right: 1.25rem;
}
@media (min-width: 640px) {
    .invite-row-mail { grid-template-columns: minmax(0, 1fr) 8.5rem 9.5rem; }
}
/* Téléphone : l'identité et les actions sur la première ligne, le reste dessous. */
@media (max-width: 639px) {
    .invite-grid.invite-row > :nth-child(2),
    .invite-grid.invite-row > :nth-child(3),
    .invite-row-mail > :nth-child(2) { grid-column: 1 / -1; }
    .invite-grid.invite-row > :nth-child(4),
    .invite-row-mail > :nth-child(3) { grid-row: 1; grid-column: 2; }
}
.icon-btn {
    width: 2rem;
    height: 2rem;
    border-radius: 0.625rem;
    display: grid;
    place-items: center;
    color: var(--text2);
    cursor: pointer;
    transition: color 150ms, background-color 150ms;
}
.icon-btn:hover { color: #ef4444; background: rgb(239 68 68 / 0.1); }
.state-pill {
    flex: none;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    white-space: nowrap;
    color: var(--text2);
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
}
</style>
