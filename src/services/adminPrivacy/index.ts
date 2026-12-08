import type { InjectionKey } from 'vue';
import { privacyCall, type PrivacyRequest } from './client';
import type { AccessInfo, CatalogPayload } from './types';
import type { DeviceConfirm } from './guard';
import type { Resource } from './resource';

export * from './client';
export * from './format';
export * from './guard';
export * from './messages';
export * from './pendingSlot';
export * from './reauth';
export * from './resource';
export * from './retention';
export * from './types';

/** Contexte partagé sous /root/privacy (injecté par PrivacyLayout) ; détruit avec la section. */
export interface PrivacyContext {
    access: AccessInfo;
    call: <T>(path: string, request?: PrivacyRequest) => Promise<T>;
    /** Noms d'organisations déjà vus (recherche), pour nommer une org connue seulement par son identifiant. */
    orgNames: Map<string, string>;
    /** Catalogue des types, chargé une fois pour toute la section. */
    catalog: Resource<CatalogPayload>;
    confirm: DeviceConfirm;
}
export const PRIVACY_CONTEXT: InjectionKey<PrivacyContext> = Symbol('adminPrivacy');
export const loadAccess = (): Promise<AccessInfo> => privacyCall<AccessInfo>('/access');
