import { PrivacyApiError } from './client';
import { DeviceConfirmationError } from './guard';

/** Codes d'erreur de synco_api (respondError) traduits. Un code inconnu ne montre jamais de détail technique. */
const MESSAGES: Readonly<Record<string, string>> = {
    // droits
    referent_required: 'Cette action est réservée au référent données.',
    super_admin_required: 'Cette action est réservée au super-administrateur.',
    device_confirm_cancelled: 'Confirmation de l’appareil annulée : rien n’a été envoyé.',
    device_confirm_unavailable: 'Cet appareil ne peut pas confirmer l’action. Mettez à niveau sa sécurité dans Paramètres › Appareils : rien n’a été envoyé.',
    wrong_pin: 'Code incorrect : rien n’a été envoyé.',
    pin_locked: 'Trop d’essais. Patientez avant de réessayer : rien n’a été envoyé.',
    device_wiped: 'Trop d’essais : les clés de cet appareil ont été effacées.',
    reauth_unavailable: 'Cet appareil exige une reconnexion récente, impossible ici : rien n’a été envoyé.',
    reauth_failed: 'La reconnexion n’a pas abouti (ou n’est pas du même compte) : rien n’a été envoyé.',
    reauth_required: 'Reconnexion trop ancienne : recommencez, votre appareil vous demandera de vous reconnecter.',
    device_confirm_failed: 'La confirmation de l’appareil a échoué : rien n’a été envoyé.',
    network: 'Synco est injoignable. Réessayez dans un instant.',
    http_401: 'Votre session Synco a expiré. Rechargez la page.',
    http_403: 'Accès refusé.',
    http_429: 'Trop de requêtes. Patientez un peu.',
    internal_error: 'Erreur côté Synco. Rien n’a été modifié par cette requête.',
    // purge manuelle
    unknown_type: 'Type de donnée inconnu.',
    not_purgeable: 'Ce type ne se purge pas à la main.',
    org_not_supported: 'Ce type n’est pas rattaché à une organisation : purgez sans organisation.',
    unknown_org: 'Organisation introuvable.',
    reason_required: 'Le motif est obligatoire (3 caractères au moins, 10 pour ouvrir une fiche).',
    invalid_preview: 'L’aperçu a expiré ou ne correspond plus. Recalculez-le.',
    retention_changed: 'Une durée a changé depuis l’aperçu. Recalculez-le.',
    nothing_to_purge: 'Rien à purger : l’aperçu ne compte aucun élément.',
    busy: 'Une purge est déjà en cours sur ce type. Réessayez plus tard.',
    failed: 'La purge a échoué. Consultez la surveillance.',
    // durées
    not_adjustable: 'La durée de ce type n’est pas réglable.',
    days_invalid: 'La durée doit être un nombre entier de jours, au moins 1.',
    out_of_bounds: 'Cette durée sort des bornes autorisées pour ce type.',
    // étude de taille
    already_running: 'Une étude de taille est déjà en cours.',
    not_running: 'Aucune étude de taille n’est en cours.',
    // demandes
    not_found: 'Introuvable.',
    invalid_input: 'Les informations saisies ne sont pas valides.',
    invalid_transition: 'Ce changement de statut n’est pas possible depuis le statut actuel.',
    user_unknown: 'Aucun compte Synco ne correspond à cet identifiant.',
    identity_not_confirmed: 'L’identité n’est pas encore confirmée : la personne doit la confirmer depuis son compte.',
    not_open: 'La demande n’est plus ouverte.',
    no_account: 'Cette demande n’est rattachée à aucun compte.',
    subject_file_open: 'La fiche est déjà ouverte.',
    subject_file_closed: 'La fiche est fermée : ouvrez-la avec un motif.',
    already_open: 'Une demande de ce type est déjà ouverte pour cette personne.',
    extension_used: 'Le délai a déjà été prolongé une fois.',
    wrong_type: 'Cette action ne s’applique pas à ce type de demande.',
    confirm_phrase: 'La phrase de confirmation ne correspond pas.',
    org_owner: 'Effacement bloqué : la personne est propriétaire d’une organisation.',
    super_admin: 'Le compte du super-administrateur ne peut pas être effacé.',
    identity_failed: 'Le service d’identité a refusé l’opération. Réessayez plus tard.',
    notify_failed: 'La personne n’a pas pu être prévenue : l’action n’a pas été effectuée.',
    // export
    too_many: 'Trop d’exports récents pour cette personne.',
    expired: 'L’export a expiré.',
};

export function errorMessage(error: unknown): string {
    const generic = 'Une erreur est survenue. Réessayez.';
    if (error instanceof DeviceConfirmationError) return MESSAGES[error.code] ?? generic;
    if (error instanceof PrivacyApiError) {
        return MESSAGES[error.code] ?? (error.status === 403 ? MESSAGES.http_403 : error.status === 401 ? MESSAGES.http_401 : undefined) ?? generic;
    }
    return generic;
}

export const isAuthError = (error: unknown): boolean => error instanceof PrivacyApiError && error.status === 401;

export const THEME_LABEL: Readonly<Record<string, string>> = {
    account: 'Compte',
    org: 'Organisations',
    content: 'Contenus',
    notifications: 'Notifications',
    ai: 'IA',
    support: 'Assistance',
    outside: 'Hors serveurs Synco',
};

export const PROTECTION_LABEL: Readonly<Record<string, string>> = {
    clear: 'en clair en base',
    server_encrypted: 'chiffré côté serveur',
    e2ee: 'chiffré de bout en bout',
};

export const LEGAL_BASIS_LABEL: Readonly<Record<string, string>> = {
    contract: 'exécution du service',
    legitimate_interest: 'intérêt légitime',
    consent: 'consentement',
    legal_obligation: 'obligation légale',
};

export const REQUEST_TYPE_LABEL: Readonly<Record<string, string>> = {
    ACCESS: 'Accès',
    PORTABILITY: 'Portabilité',
    ERASURE: 'Effacement',
    RECTIFICATION: 'Rectification',
    OPPOSITION: 'Opposition',
    RESTRICTION: 'Limitation',
};

export const REQUEST_STATUS_LABEL: Readonly<Record<string, string>> = {
    RECEIVED: 'Reçue',
    IDENTITY_PENDING: 'Identité à confirmer',
    IN_PROGRESS: 'En cours',
    BLOCKED: 'Bloquée',
    DONE: 'Faite',
    REFUSED: 'Refusée',
};

export const STATUS_CODE_LABEL: Readonly<Record<string, string>> = {
    org_owner: 'propriétaire d’organisation',
    identity_unconfirmed: 'identité non confirmée',
    legal_hold: 'conservation légale',
    manifestly_unfounded: 'manifestement infondée',
    excessive: 'excessive',
    erase_incomplete: 'effacement à terminer',
    other: 'autre motif',
};

export const CHANNEL_LABEL: Readonly<Record<string, string>> = { APP: 'App', EMAIL: 'E-mail', MAIL: 'Courrier' };

export const ACTION_LABEL: Readonly<Record<string, string>> = {
    'purge.preview': 'Aperçu de purge',
    'purge.execute': 'Purge manuelle',
    'retention.set': 'Durée modifiée',
    'retention.reset': 'Durée rétablie',
    'retention.preview': 'Aperçu de durée',
    'referent.grant': 'Référent nommé',
    'referent.revoke': 'Référent retiré',
    'request.create': 'Demande créée',
    'request.update': 'Demande modifiée',
    'subject.open': 'Fiche ouverte',
    'subject.view': 'Fiche consultée',
    'export.start': 'Export lancé',
    'erase.execute': 'Effacement',
    'erase.blocked': 'Effacement bloqué',
    'study.start': 'Étude de taille lancée',
    'study.cancel': 'Étude de taille annulée',
    'study.finish': 'Étude de taille terminée',
};

export const ALERT_LABEL: Readonly<Record<string, string>> = {
    no_success: 'aucune purge réussie depuis trop longtemps',
    consecutive_failures: 'échecs successifs',
    backlog_growing: 'l’arriéré grandit',
    request_late: 'demande en retard',
    request_due_2d: 'demande à échéance sous 2 jours',
    request_due_7d: 'demande à échéance sous 7 jours',
};
