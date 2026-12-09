import { openedOrg } from '@/assets/var';

/**
 * Chemin de la conversation privée avec un utilisateur, dans l'organisation
 * ouverte.
 *
 * `/:orgId/chat/:userId` attend l'id du MEMBRE (OrgMember.id, cf. le
 * `recipient` de ChatView.vue), pas l'id de l'utilisateur. Un DMMessage
 * (senderId/recipientId), un User ou le résultat de l'outil IA list_members
 * ne portent que l'id utilisateur : y mettre directement cet id ouvrait une
 * conversation vide, sans destinataire.
 *
 * Utilisateur absent de l'organisation ouverte : liste des conversations.
 */
export function dmRouteForUser(userId: string | null | undefined): string {
    const org = openedOrg.value;
    if (!org) return '/';
    const memberId = userId
        ? org.members?.find(m => m.userId === userId || m.user?.id === userId)?.id
        : undefined;
    return memberId ? `/${org.id}/chat/${memberId}` : `/${org.id}/chat`;
}
