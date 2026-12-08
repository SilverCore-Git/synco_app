/**
 * Garde des actions destructrices (R11, PC166 §4.3) : purge, effacement, changement de durée.
 *
 * Juste avant l'envoi, l'appareil redemande sa confirmation (PIN local, passkey, biométrie ou « Autoriser » de
 * l'extension, selon le coffre de l'appareil : même mécanisme que Paramètres › Appareils). Le PIN ne quitte JAMAIS
 * l'appareil et n'est pas une preuve pour le serveur : c'est une protection locale contre l'usage d'une session
 * laissée ouverte. Le serveur décide seul (admin, référent, jetons d'aperçu, phrase d'effacement).
 */
import { privacyCall, type Fetcher, type PrivacyRequest } from './client';

export type DeviceConfirm = (reason: string) => Promise<void>;

export type DeviceConfirmCode = 'device_confirm_cancelled' | 'device_confirm_unavailable' | 'wrong_pin' | 'pin_locked' | 'device_wiped' | 'device_confirm_failed';

export class DeviceConfirmationError extends Error {
    readonly code: DeviceConfirmCode;
    constructor(code: DeviceConfirmCode) {
        super(code);
        this.name = 'DeviceConfirmationError';
        this.code = code;
    }
}

/** Confirme sur l'appareil, puis seulement envoie. Sans confirmation, `send` n'est jamais appelé. */
export async function sendGuarded<T>(confirm: DeviceConfirm, reason: string, send: () => Promise<T>): Promise<T> {
    await confirm(reason);
    return send();
}

export function guardedCall<T>(confirm: DeviceConfirm, reason: string, path: string, request: PrivacyRequest, fetcher?: Fetcher): Promise<T> {
    return sendGuarded(confirm, reason, () => privacyCall<T>(path, request, fetcher));
}
