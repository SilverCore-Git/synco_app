import { computed, shallowRef, watch, type ComputedRef } from 'vue';
import { openedOrg } from '@/assets/var';
import { avatarColor } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import { openProfile } from '@/composables/useProfile';
import { AccessError, accessChangeFor, effectiveLevel, fetchItemAccess, saveItemAccess, type AccessLevel, type ItemAccess } from '@/composables/useItemAccess';
import type { User } from '@/types/types';

/**
 * « Présents » d'un fichier en collaboration (document, tableau blanc, PDF) : qui l'a ouvert en ce
 * moment, ses droits, et pour le propriétaire le réglage de ces droits. Une seule logique pour tous les
 * éditeurs ; chacun fournit ses participants (sa session) et, s'il en a, la position des curseurs.
 */

/** Une personne qui a le fichier ouvert (plusieurs fenêtres d'un même membre : une seule ligne). */
export interface PresencePerson {
    userId: string;
    name: string;
    avatarUrl?: string;
    /** Couleur de son curseur. */
    color: string;
    canWrite: boolean;
    me: boolean;
    tabs: number;
    /** Son curseur est quelque part : on peut s'y rendre. */
    hasCursor: boolean;
    /** Ses droits sur le fichier, quand le lecteur peut les régler (propriétaire). */
    access?: AccessLevel;
}

/** Un participant de la session (une fenêtre). */
export interface PresencePeer {
    userId: string;
    canWrite: boolean;
}

export interface PresencePeopleOptions {
    fileId: () => string;
    userId: () => string;
    /** Notre propre droit d'écrire. */
    canWrite: () => boolean;
    /** Les autres fenêtres de la session. */
    peers: () => Iterable<PresencePeer>;
    displayName: (userId: string) => string;
    /** Le lecteur peut régler les droits (propriétaire d'un fichier d'espace). */
    canManageAccess: () => boolean;
    /** La liste est affichée : les droits ne sont lus qu'à ce moment-là. */
    active: () => boolean;
    hasCursor?: (userId: string) => boolean;
}

const ACCESS_LABEL: Record<AccessLevel, string> = { none: 'aucun accès', read: 'lecture seule', write: 'peut modifier' };

export function usePresencePeople(opts: PresencePeopleOptions): {
    people: ComputedRef<PresencePerson[]>;
    refreshAccess: () => Promise<void>;
    setAccess: (userId: string, level: AccessLevel) => Promise<void>;
    openPeerProfile: (userId: string, event?: MouseEvent) => void;
} {
    const toast = useToast();
    const memberOf = (userId: string) => openedOrg.value?.members?.find((m) => m.userId === userId);

    /** Droits du fichier, chargés à l'affichage quand le lecteur peut les régler. */
    const access = shallowRef<ItemAccess | null>(null);
    let accessSeq = 0;
    async function refreshAccess(): Promise<void> {
        if (!opts.canManageAccess()) { access.value = null; return; }
        const seq = ++accessSeq;
        try {
            const a = await fetchItemAccess('file', opts.fileId());
            if (seq === accessSeq) access.value = a;
        } catch {
            if (seq === accessSeq) access.value = null;
        }
    }
    watch(() => opts.active() && opts.canManageAccess(), (on) => { if (on) void refreshAccess(); }, { immediate: true });

    const people = computed<PresencePerson[]>(() => {
        const me = opts.userId();
        const byUser = new Map<string, PresencePerson>();
        const add = (userId: string, write: boolean) => {
            const known = byUser.get(userId);
            if (known) { known.tabs += 1; known.canWrite ||= write; return; }
            const name = opts.displayName(userId);
            const row = access.value?.canManage ? access.value.members.find((r) => r.userId === userId) : undefined;
            byUser.set(userId, {
                userId, name, avatarUrl: memberOf(userId)?.user?.avatarUrl, color: avatarColor(name),
                canWrite: write, me: userId === me, tabs: 1, hasCursor: userId !== me && (opts.hasCursor?.(userId) ?? false),
                access: row && !row.locked && userId !== me ? effectiveLevel(row) : undefined,
            });
        };
        add(me, opts.canWrite());
        for (const p of opts.peers()) add(p.userId, p.canWrite);
        return [...byUser.values()].sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, 'fr'));
    });

    /** Réglage depuis Présents : appliqué tout de suite ; le serveur met à jour (ou exclut) la personne dans la session. */
    async function setAccess(userId: string, level: AccessLevel): Promise<void> {
        const current = access.value;
        const row = current?.members.find((r) => r.userId === userId);
        if (!current || !row || row.locked || effectiveLevel(row) === level) return;
        const change = accessChangeFor(row, level);
        access.value = { ...current, members: current.members.map((r) => (r.userId === userId ? { ...r, override: change.level === 'inherit' ? null : change.level } : r)) };
        try {
            await saveItemAccess('file', opts.fileId(), [change]);
            toast.show(`${opts.displayName(userId)} : ${ACCESS_LABEL[level]}.`, 'success');
        } catch (e) {
            toast.show(e instanceof AccessError ? e.message : 'Erreur de sauvegarde', 'error');
        } finally {
            void refreshAccess();
        }
    }

    function openPeerProfile(userId: string, event?: MouseEvent): void {
        const user = memberOf(userId)?.user as User | undefined;
        if (!user) return void toast.show("Ce profil n'est pas disponible.", 'warning');
        openProfile(user, event);
    }

    return { people, refreshAccess, setAccess, openPeerProfile };
}
