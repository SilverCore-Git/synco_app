import { user } from '@/assets/var';
import type { CryptoErrorInfo } from '@/types/types';
import { cryptoErrorInfo } from './cryptoErrors';

/**
 * Texte mis à la place d'un message non déchiffré, là où seul du texte s'affiche (citation, aperçu, notification). Dans la
 * conversation, le message porte `cryptoError` et CryptoErrorCard.vue l'explique.
 */
export const undecryptableMessageText = (): string => '🔒 Message illisible sur cet appareil';

/**
 * Compte lecteur encore en v3 : l'échec vient presque toujours d'un message écrit par un compte plus récent. Les messages ne
 * portent pas la version de leur auteur, seule celle du lecteur est connue. Préfixe dupliqué de e2eeV4/runtime.ts
 * (V4_SALT_PREFIX), l'importer créerait un cycle avec crypto.ts.
 */
const isOldReader = (): boolean => !user.value?.pinSalt?.startsWith('v4:');

export const messageCryptoError = (e: unknown, extra: Record<string, string | number | null | undefined>): CryptoErrorInfo =>
    cryptoErrorInfo('message', e, extra, isOldReader() ? 'old-account' : undefined);
