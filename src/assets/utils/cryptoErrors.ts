import type { CryptoErrorDetail, CryptoErrorInfo } from '@/types/types';

/**
 * Erreurs de chiffrement et de déchiffrement montrées à l'utilisateur : un titre, une phrase et la page de doc qui explique
 * quoi faire. `details` est le relevé technique, affiché seulement en mode développeur (CryptoErrorCard.vue, toasts).
 *
 * `details` ne porte JAMAIS de clé, de chiffré ni de contenu : il est copié tel quel dans un rapport.
 * Les classes d'erreur sont reconnues par leur `name`, pas importées : ce module sert à des fichiers qu'elles importent.
 */

const HELP_PAGE = 'https://docs.synco.one/01-prise-en-main/depannage';

/** Ce qui a échoué, donc ce que la phrase désigne. */
export type CryptoErrorSubject = 'message' | 'file' | 'room' | 'send';

type Cause =
    | 'missing-key'      // clé absente de cet appareil
    | 'unreadable'       // clé présente, mais le chiffré ne s'ouvre pas
    | 'key-refused'      // clé servie dont l'origine n'est pas valide
    | 'key-changed'      // autre clé que celle retenue sur cet appareil
    | 'key-pending'      // origine pas encore confirmée : lecture seule
    | 'sender'           // signature de l'expéditeur invalide
    | 'locked'           // chiffrement verrouillé
    | 'old-account';     // compte lecteur encore en v3

const CAUSE_BY_NAME: Record<string, Cause> = {
    KeyEnvelopeError: 'key-refused',
    ThreadUpdateRequiredError: 'key-refused',
    KeyChangedError: 'key-changed',
    UntrustedKeyError: 'key-changed',
    UnprovenKeyError: 'key-pending',
    DmKeyUnusableError: 'missing-key',
    NoFileKeyError: 'missing-key',
    WorkspaceKeyNotSharedError: 'missing-key',
    StaffKeyNotSharedError: 'missing-key',
    MissingMessageKeyError: 'missing-key',
    MessageAuthError: 'unreadable',
    E2eeV4Error: 'unreadable',
    // WebCrypto : mauvaise clé ou données modifiées.
    OperationError: 'unreadable',
    InvalidAccessError: 'unreadable',
    DataError: 'unreadable',
};

/** Aucune clé de cette version ici : le message n'a pas été essayé avec une autre. */
export class MissingMessageKeyError extends Error {
    constructor() {
        super('Clé de cette version absente de cet appareil');
        this.name = 'MissingMessageKeyError';
    }
}

const nameOf = (e: unknown): string => (e as { name?: unknown } | null)?.name as string ?? '';

/** Cette erreur vient-elle du chiffrement (et non du réseau, d'un format de fichier…) ? */
export const isCryptoError = (e: unknown): boolean => nameOf(e) in CAUSE_BY_NAME;

type Copy = { title: string; text: string };

const SUBJECT: Record<Exclude<CryptoErrorSubject, 'send'>, { it: string; lost: string }> = {
    message: { it: 'Ce message', lost: 'chiffré' },
    file: { it: 'Ce fichier', lost: 'chiffré' },
    room: { it: 'Cette conversation', lost: 'chiffrée' },
};

function copyFor(cause: Cause, subject: CryptoErrorSubject): Copy {
    if (subject === 'send') {
        const title = "Message non envoyé";
        switch (cause) {
            case 'missing-key': return { title, text: "Cet appareil n'a pas la clé de cette conversation." };
            case 'key-refused':
            case 'key-changed': return { title, text: "La clé de cette conversation n'a pas pu être vérifiée. Par sécurité, rien n'est parti." };
            case 'key-pending': return { title, text: 'Cet appareil attend la confirmation de la clé de cette conversation.' };
            case 'locked': return { title, text: 'Déverrouillez vos messages, puis réessayez.' };
            default: return { title, text: "Le chiffrement a échoué, rien n'est parti. Réessayez." };
        }
    }
    const { it, lost } = SUBJECT[subject];
    switch (cause) {
        case 'missing-key': return { title: `${it} n'est pas lisible ici`, text: `${lost === 'chiffrée' ? 'Elle a été chiffrée' : 'Il a été chiffré'} avec une clé que cet appareil n'a pas.` };
        case 'key-refused': return { title: `${it} reste ${subject === 'room' ? 'fermée' : 'fermé'}`, text: "L'origine de la clé n'a pas pu être vérifiée. Par sécurité, Synco ne l'utilise pas." };
        case 'key-changed': return { title: `${it} reste ${subject === 'room' ? 'fermée' : 'fermé'}`, text: 'La clé a changé de façon inattendue. Vérifiez-la auprès de votre contact.' };
        case 'key-pending': return { title: `${it} est en lecture seule`, text: "Cet appareil attend la confirmation de la clé." };
        case 'sender': return { title: 'Message masqué', text: "Son expéditeur n'a pas pu être vérifié." };
        case 'locked': return { title: `${it} est ${subject === 'room' ? 'verrouillée' : 'verrouillé'}`, text: 'Déverrouillez vos messages pour continuer.' };
        case 'old-account': return { title: `${it} n'est pas lisible ici`, text: "Votre compte utilise un ancien chiffrement. Mettez-le à jour dans Paramètres › Appareils." };
        default: return { title: `${it} n'a pas pu être ${subject === 'room' ? 'ouverte' : 'déchiffré'}`, text: 'Rechargez Synco. Si le problème continue, consultez l\'aide.' };
    }
}

/** Relevé technique d'une erreur : son type et son motif. Un message de JSON.parse cite le texte lu, donc jamais repris. */
export function technicalDetails(e: unknown, extra: Record<string, string | number | null | undefined> = {}): CryptoErrorDetail[] {
    const out: CryptoErrorDetail[] = [];
    const add = (label: string, value: unknown) => {
        if (value !== null && value !== undefined && value !== '') out.push({ label, value: String(value).slice(0, 300) });
    };
    if (e) {
        const err = e as { reason?: unknown; status?: unknown; message?: unknown };
        add('Erreur', nameOf(e) || 'Erreur');
        if (nameOf(e) !== 'SyntaxError') add('Message', err.message);
        if (typeof err.reason === 'string') add('Motif', err.reason);
        if (typeof err.status === 'number') add('Statut', err.status);
    }
    for (const [label, value] of Object.entries(extra)) add(label, value);
    return out;
}

/** Format d'un message d'après son vecteur (`m2.`, `d4.`…), sans rien d'autre de ce champ. */
export const messageFormat = (iv: string | null | undefined): string => /^([a-z]\d)\./.exec(iv ?? '')?.[1] ?? 'ancien';

/** Erreur à montrer. `cause` prime sur ce que dit l'erreur (expéditeur invalide, compte ancien…). */
export function cryptoErrorInfo(
    subject: CryptoErrorSubject,
    e: unknown,
    extra?: Record<string, string | number | null | undefined>,
    cause?: Cause,
): CryptoErrorInfo {
    const c = cause ?? CAUSE_BY_NAME[nameOf(e)] ?? 'unreadable';
    return { ...copyFor(c, subject), helpUrl: `${HELP_PAGE}#messages-et-fichiers-illisibles`, details: technicalDetails(e, { Cause: c, ...extra }) };
}

/** Relevé prêt à coller dans un rapport. */
export const detailsAsText = (details: readonly CryptoErrorDetail[]): string => details.map((d) => `${d.label} : ${d.value}`).join('\n');
