import { computed, ref } from 'vue';
import { isOlderThan, parseVersion } from '@/assets/utils/semver';
import { debugWarn } from '@/assets/utils/debugLog';

/**
 * Version minimale de l'app publiée par l'API (PC107, GET /api/app/min-version, publique).
 * Une app plus ancienne affiche un bandeau « mettez à jour » (MinVersionBanner.vue), non bloquant
 * et refermable pour la session. Toute erreur (hors ligne, API ancienne sans la route, valeur
 * illisible) laisse le bandeau caché : on ne gêne jamais l'utilisateur sur une incertitude.
 *
 * Version EXIGÉE (`requiredVersion`, D59) : en dessous, l'API refuse l'app (426, ou refus de la socket, code
 * `APP_TOO_OLD`) et OutdatedAppScreen.vue remplace l'app. Appris à l'ouverture, ou par le premier refus en cours de session.
 */
export const APP_TOO_OLD = 'APP_TOO_OLD';

const DISMISS_KEY = 'synco.minVersionBannerDismissed';

const minVersion = ref<string | null>(null);
const requiredVersion = ref<string | null>(null);
/** Refus de l'API : il fait foi, même si la comparaison locale dit le contraire. */
const refused = ref(false);

/** App trop ancienne pour ce serveur : elle ne peut plus être utilisée. */
export const appOutdated = computed(() => refused.value || isOlderThan(__APP_BUILD__.version, requiredVersion.value));

/** Lit un refus de l'API (corps d'un 426, ou `data` d'un refus de socket). Rend vrai si c'en est un. */
export function noteAppRefusal(body: unknown): boolean {
    const b = body as { code?: unknown; requiredVersion?: unknown } | null | undefined;
    if (b?.code !== APP_TOO_OLD) return false;
    if (parseVersion(b.requiredVersion)) requiredVersion.value = b.requiredVersion as string;
    refused.value = true;
    return true;
}
const dismissed = ref(readDismissed());
let requested = false;

function readDismissed(): boolean {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
}

const versionField = (body: unknown, field: 'minVersion' | 'requiredVersion'): string | null => {
    const v = (body as Record<string, unknown> | null)?.[field];
    return parseVersion(v) ? (v as string) : null;
};
export const minVersionFromBody = (body: unknown) => versionField(body, 'minVersion');
export const requiredVersionFromBody = (body: unknown) => versionField(body, 'requiredVersion');

async function load(): Promise<void> {
    if (requested) return;
    requested = true;
    try {
        const res = await fetch(`${import.meta.env.VITE_API_URL}/api/app/min-version`, { credentials: 'omit' });
        if (!res.ok) return;
        const body = await res.json();
        minVersion.value = minVersionFromBody(body);
        requiredVersion.value = requiredVersionFromBody(body);
    } catch (e) {
        requested = false;
        debugWarn('[min-version] lecture impossible', e);
    }
}

export default function useMinAppVersion() {
    const outdated = computed(() => isOlderThan(__APP_BUILD__.version, minVersion.value));
    const visible = computed(() => outdated.value && !dismissed.value);
    function dismiss() {
        dismissed.value = true;
        try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* stockage indisponible : fermé jusqu'au rechargement */ }
    }
    return { visible, minVersion, requiredVersion, currentVersion: __APP_BUILD__.version, load, dismiss };
}
