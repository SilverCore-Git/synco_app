import type { InjectionKey } from 'vue';
import type { FormFieldRef } from '@embedpdf/plugin-signature';

/**
 * Multisignature (E_SIGNATURE_FEATURE.md §12) : une zone de signature = un signataire. Chaque zone
 * se signe seule ; une demande de signature en attente réserve sa zone à son destinataire.
 * Les zones sont désignées par leur nom de champ, stable d'un enregistrement à l'autre.
 */

export interface SignatureZoneField {
    ref: FormFieldRef;
    name: string;
    kind: string;
}

/** Ce qu'une zone non signée propose à la personne qui regarde le document. */
export type ZoneAction =
    /** Elle peut la signer maintenant. */
    | { kind: 'sign' }
    /** Réservée à quelqu'un d'autre (demande en attente). */
    | { kind: 'reserved'; label: string | null }
    /** Ni l'un ni l'autre (lecture seule, signature indisponible). */
    | { kind: 'idle' };

export interface SignatureZone {
    name: string;
    /** Numéro de la zone dans le document, à partir de 1 (ordre des champs). */
    number: number;
    action: ZoneAction;
}

/** Une zone de signature du document, telle que la voient le panneau des demandes et la barre. */
export interface WorkspaceZone {
    name: string;
    number: number;
    signed: boolean;
}

export interface SignatureZoneContext {
    zoneOf(ref: FormFieldRef): SignatureZone | null;
    activate(name: string): void;
}

export const SignatureZoneKey: InjectionKey<SignatureZoneContext> = Symbol('signatureZones');

export const sameFieldRef = (a: FormFieldRef, b: FormFieldRef): boolean =>
    a.kind === 'objectNumber'
        ? b.kind === 'objectNumber' && a.objectNumber === b.objectNumber
        : b.kind === 'fqn' && a.name === b.name;

/** Les zones de signature du document, dans l'ordre des champs, numérotées. */
export function signatureZonesOf(fields: readonly SignatureZoneField[]): { ref: FormFieldRef; name: string; number: number }[] {
    return fields.filter((f) => f.kind === 'signature').map((f, i) => ({ ref: f.ref, name: f.name, number: i + 1 }));
}

/** La référence d'une zone d'après son nom (celle que porte une demande). */
export const zoneRef = (name: string): FormFieldRef => ({ kind: 'fqn', name });

/** Libellé court d'une zone : « Zone 2 », et pour qui elle est réservée. */
export function zoneTitle(number: number, label?: string | null): string {
    return label ? `Zone ${number} · ${label}` : `Zone ${number}`;
}
