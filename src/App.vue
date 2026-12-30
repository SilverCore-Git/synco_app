<script setup lang="ts">

import { orgNav } from './assets/orgOpen';
import Loader from './components/LogoLoader.vue';
import SpinLoader from './components/SpinLoader.vue';
import ConnectionErrorScreen from './components/ConnectionErrorScreen.vue';
//import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import init, { refetchUser } from './assets/init';
import { isLittleScreen, isLoaded, user } from './assets/var';
import type { User } from '@/types/types';
import Notifications from './components/overlay/Notifications.vue';
import TransfersPanel from './components/overlay/TransfersPanel.vue';
import TaskPanelDock from './views/OrgSpace/components/TaskPanel/TaskPanelDock.vue';
import AgentDockColumn from './components/agentDock/AgentDockColumn.vue';
import WhiteboardHost from './components/whiteboard/WhiteboardHost.vue';
import WhiteboardDockBar from './components/whiteboard/WhiteboardDockBar.vue';
import MultiToolBar from './components/multiTool/MultiToolBar.vue';
import ExtensionSuggestion from './components/overlay/ExtensionSuggestion.vue';
import UpdateAvailable from './components/overlay/UpdateAvailable.vue';
import MinVersionBanner from './components/overlay/MinVersionBanner.vue';
import OutdatedAppScreen from './components/OutdatedAppScreen.vue';
import useMinAppVersion, { appOutdated } from './composables/useMinAppVersion';
import V4MigrationDialog from './components/e2ee/V4MigrationDialog.vue';
import V5MigrationDialog from './components/e2ee/V5MigrationDialog.vue';
import useE2eeMigration from './composables/useE2eeMigration';
import ConnectionStatusBanner from './components/overlay/ConnectionStatusBanner.vue';
import RateLimitOverlay from './components/overlay/RateLimitOverlay.vue';
import AiGatewayConsent from './components/common/AiGatewayConsent.vue';
import UserProfile from './components/overlay/UserProfile.vue';
import useTheme from './composables/useTheme';
import { applyPalette } from './assets/themePalettes';
import useMotion from './composables/useMotion';
import { initKC, isTauriPlatform, loginWithSystemBrowser } from './assets/keycloak';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import DesktopLogin from './components/auth/DesktopLogin.vue';
import type { LoginFailure } from './assets/loginReturn';
import { rememberDesktopAccount } from './assets/desktopAccount';
import { E2EEUnloked, setupFirstTimeSecurityV3, unlockSecurity, unlockSecurityV3, SALT_V2_PREFIX, SALT_V3_PREFIX, privateKey, lockSecurity, assertOwnPublicKeyMatches, OwnKeyMismatchError, rewrapLegacyPrivateKeyV3, generateSigningKeypairForMigration, openV3IdentityForMigration } from './assets/utils/crypto';
import sfetch from './assets/utils/sfetch';
import { useToast } from './composables/useToast';
import { startPendingKeyRequests } from './services/e2ee/pendingKeyRequests';
import TopBar from './components/layout/topBar.vue';
import useSecurePeer from './composables/useSecurePeer';
import useAppPresence from './composables/useAppPresence';
import useDiscordPresence from './composables/useDiscordPresence';
import CallOverlay from './components/peer/CallOverlay.vue';
import waitFor from './assets/utils/waitfor';
import { debugLog } from './assets/utils/debugLog';
import Popup from './components/Popup.vue';
import BannedScreen from './components/BannedScreen.vue';
import { isProfileOpen, profileUser, closeProfile } from './composables/useProfile';
import V4Gate from './components/e2ee/V4Gate.vue';
import { isV4Account, sealedFrom } from './assets/e2eeV4/runtime';
import { httpV4Api } from './assets/e2eeV4/api';
import { onSessionLocked, onSessionUnlocked } from './services/e2eeIdentity';
import { pinDirectorySignKeys } from '@/assets/utils/keyTrust';
import { discardV3Migration, handOffV3Migration } from './assets/e2eeV4/v3MigrationHandoff';
import useFavicon from './composables/useFavicon';
import { banned } from './composables/useBanStatus';
import { syncSystemBars } from './assets/nativeSystemBars';
import { startNativePush, type PushTapData } from './assets/nativePush';
import { startNativeCallBridge, type NativeCallAction } from './assets/nativeCalls';
import { answerMeetFromNotification } from './composables/usePrivatMeet';
import useDesktopCallPopup from './composables/useDesktopCallPopup';
import { useNotification, type AppNotification } from './composables/useNotification';

const toast = useToast();

// Version exigée (D59) lue dès l'ouverture, sans attendre la connexion ni le code PIN.
void useMinAppVersion().load();

// Notifications push de l'app mobile (Capacitor) : une fois l'utilisateur chargé, on enregistre
// l'appareil auprès de synco_api ; le tap sur une notification ouvre l'écran correspondant.
const { handleNotificationClick } = useNotification();
function openPushedNotification({ notificationId, type, ...data }: PushTapData) {
  if (notificationId && type) {
    handleNotificationClick({ id: notificationId, type, data } as unknown as AppNotification);
  } else if (data.route) {
    void router.push(data.route);
  }
}
watch(() => (isLoaded.value ? user.value?.id : undefined), (userId) => {
  if (!userId) return;
  void startNativePush(userId, openPushedNotification);
  void startNativeCallBridge(onNativeCallAction);
}, { immediate: true });

// App de bureau : pop-up d'appel entrant toujours au premier plan quand la fenêtre n'a pas le focus.
useDesktopCallPopup();

// Notification d'appel native d'Android (appel DM ou invitation à une session éphémère) : « Répondre »
// décroche dès que l'appelant a recomposé, toucher la notification affiche la carte d'appel entrant.
function onNativeCallAction({ action, kind, callerId }: NativeCallAction) {
  const autoAccept = action === 'answer';
  if (kind === 'meet') void answerMeetFromNotification(callerId, autoAccept);
  else void answerCallFromNotification(callerId, autoAccept);
}
const { resolvedTheme: theme, palette, paletteLoaded } = useTheme();

// Animations (Paramètres › Apparence) : reflétées sur <html> pour que le CSS
// puisse les couper partout (classe motion-off).
const { animationsEnabled } = useMotion();
watch(animationsEnabled, (on) => {
  document.documentElement.classList.toggle('motion-off', !on);
}, { immediate: true });
const pin = ref<string>('');
const pinLoading = ref<boolean>(false);

// Initialize P2P peer connection
const { initPeer, answerFromNotification: answerCallFromNotification } = useSecurePeer();

import router from '@/router';
import { bannedMayShowRoute } from '@/services/myData';
import { openedOrg } from '@/assets/var';
import { dmRouteForUser } from '@/assets/utils/dmRoute';
import { SoundService } from '@/services/SoundService';

// Handler pour envoyer un message depuis le profil
const handleSendMessageFromProfile = (targetUser: User) => {
  if (openedOrg.value?.id) {
    router.push(dmRouteForUser(targetUser.id));
  }
};

// Thème de couleur : avant la lecture du compte, main.ts a déjà posé le dernier choix connu (localStorage).
watch([palette, paletteLoaded], ([p, loaded]) => {
  if (loaded) applyPalette(p);
}, { immediate: true });

watch(() => theme.value, () => {
  document.body.className = theme.value;
  // Android : barres système au fond du thème qui vient d'être posé (nativeSystemBars.ts).
  syncSystemBars(theme.value);
}, { immediate: true })

// Demandes de clé de salon en attente : servies à chaque connexion déverrouillée (pendingKeyRequests.ts).
startPendingKeyRequests();

watch(() => E2EEUnloked.value, (isUnlocked) => {
  if (isUnlocked) {
    onSessionUnlocked();
  } else {
    onSessionLocked();
    pin.value = '';
    // Clés v3 remises pour la migration mais pas encore prises : effacées au verrouillage.
    discardV3Migration();
  }
});

// Clés de signature des membres, épinglées dès l'ouverture de l'organisation : leur renouvellement se prouve ensuite.
watch([() => openedOrg.value?.members, () => E2EEUnloked.value], ([members, unlocked]) => {
  if (members?.length && unlocked) void pinDirectorySignKeys(members);
});

// Compte banni : l'écran de bannissement, sauf sur la route « Mes données » (PC123).
const bannedShowsRoute = computed(() => bannedMayShowRoute(router.currentRoute.value.name));

const authenticated = ref<boolean>(false);
// Vrai une fois que Keycloak a répondu (session restaurée ou non) : avant, on ne sait pas encore s'il faut
// demander la connexion, et l'écran de chargement reste affiché au lieu de l'écran de connexion.
const authChecked = ref<boolean>(false);
const isTauri = isTauriPlatform();
const tauriLoginLoading = ref<boolean>(false);
const tauriLoginError = ref<LoginFailure | null>(null);
const pinSetup = computed(() =>
  user.value?.pinSalt?.trim() &&
  user.value?.keyIv?.trim() &&
  user.value?.encryptedPrivateKey?.trim()
);
const isResettingPIN = ref<boolean>(false);
// D6 : réinitialisation du PIN d'un compte v3 alors que la v5 est ouverte → V4Gate (nouvelles clés v5).
const v5Reset = ref<boolean>(false);
// Réinitialisation v5 terminée (compte passé en v4:) : l'écran PIN v3 n'a plus rien à réinitialiser.
watch(() => user.value?.pinSalt, (salt) => {
  if (isV4Account(salt)) { isResettingPIN.value = false; v5Reset.value = false; }
});

// Three PIN schemes coexist, detected by the pinSalt prefix (must match
// crypto.ts's SALT_V2_PREFIX/SALT_V3_PREFIX exactly, checked in that order
// so a future v4 salt is never misclassified and legacy/v2 accounts never
// accidentally get routed through v3 logic):
// - legacy (no prefix): the original 4-digit PIN, fully client-side.
// - v2 ("v2:"): 6-10 digit PIN, fully client-side, higher PBKDF2 count.
// - v3 ("v3:"): back to 4 digits — the offline-bruteforce resistance now
//   comes from a server-held wrapSecret gated behind a rate-limited unlock
//   endpoint (see crypto.ts's SALT_V3_PREFIX comment), not from PIN length.
// v3 is the sole target for every new setup and every PIN reset going
// forward, regardless of which scheme the account was on before.
//
// v4 ("v4:", doc/securite/13-e2ee-v4-multi-appareil.md) : plus aucun PIN côté
// serveur, l'identité est enveloppée par une clé de compte que détiennent les
// appareils. Écran dédié (V4Gate) ; tout compte neuf est créé en v4.
type PinScheme = 'legacy' | 'v2' | 'v3' | 'v4';
const pinScheme = computed<PinScheme>(() => {
  const salt = user.value?.pinSalt || '';
  if (isV4Account(salt)) return 'v4';
  if (salt.startsWith(SALT_V3_PREFIX)) return 'v3';
  if (salt.startsWith(SALT_V2_PREFIX)) return 'v2';
  return 'legacy';
});
const isUnlockMode = computed(() => pinSetup.value && !isResettingPIN.value);
// v4 : compte v4, ou compte neuf (création directement en v4). Les comptes
// legacy / v2 / v3 gardent exactement l'écran PIN ci-dessous.
const v4GateMode = computed<'unlock' | 'onboard' | 'reset' | null>(() => {
  if (pinScheme.value === 'v4') return 'unlock';
  if (isResettingPIN.value && v5Reset.value) return 'reset';
  if (!pinSetup.value && !isResettingPIN.value) return 'onboard';
  return null;
});

const MIN_PIN_LENGTH = 6;
const MAX_PIN_LENGTH = 10;
const pinMaxLength = computed(() => {
  if (isResettingPIN.value || !pinSetup.value) return 4; // every new setup/reset targets v3
  return pinScheme.value === 'v2' ? MAX_PIN_LENGTH : 4; // legacy and v3 unlock: 4
});
const canSubmitPin = computed(() => {
  const min = (isResettingPIN.value || !pinSetup.value || pinScheme.value !== 'v2') ? 4 : MIN_PIN_LENGTH;
  return pin.value.length >= min;
});

// Lockout state for v3 unlock attempts (see submit()'s v3 branch below).
const lockoutCountdown = ref<number>(0);
let lockoutTimer: ReturnType<typeof setInterval> | null = null;
const startLockoutCountdown = (seconds: number) => {
  lockoutCountdown.value = seconds;
  if (lockoutTimer) clearInterval(lockoutTimer);
  lockoutTimer = setInterval(() => {
    lockoutCountdown.value -= 1;
    if (lockoutCountdown.value <= 0) {
      clearInterval(lockoutTimer!);
      lockoutTimer = null;
    }
  }, 1000);
};
const formatDuration = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min`;
  return `${Math.ceil(seconds / 3600)}h`;
};

// Round-trip verifier -> wrapSecret (POST /me/pin/unlock), partagé entre le
// déverrouillage v3 normal et la migration de la clé de signature (FC4 §2) —
// même traitement du verrouillage après trop d'essais dans les deux cas.
const fetchWrapSecret = async (verifier: string): Promise<{ wrapSecret: string }> => {
  const res = await sfetch('/api/users/me/pin/unlock', {
    method: 'POST',
    body: JSON.stringify({ verifier })
  });
  if (res.status === 429) {
    const body = await res.json();
    throw Object.assign(new Error('locked'), { locked: true, retryAfterSeconds: body.retryAfterSeconds });
  }
  if (!res.ok) {
    throw Object.assign(new Error('invalid'), { locked: false });
  }
  return res.json();
};

// FC4 §2 : compte déverrouillé (ou tout juste migré v3) sans clé de
// signature encore générée — génère la paire manquante et l'envoie au
// serveur. `pin`/`salt` doivent être ceux actuellement actifs (si une
// migration legacy → v3 vient de réussir, appeler avec le salt v3 flambant
// neuf, pas l'ancien). Best-effort : un échec est journalisé, retenté au
// prochain déverrouillage puisque user.value.publicSignKey reste vide.
const migrateSigningKeyIfNeeded = async (pinValue: string, salt: string) => {
  if (user.value?.publicSignKey) return;
  try {
    const doFetch = salt.startsWith(SALT_V3_PREFIX) ? fetchWrapSecret : undefined;
    const signing = await generateSigningKeypairForMigration(pinValue, salt, doFetch);
    const res = await sfetch('/api/users/me/signKey', { method: 'PATCH', body: JSON.stringify(signing) });
    if (res.ok) await refetchUser();
  } catch (e) {
    console.warn('[E2EE] Génération de la clé de signature impossible pour le moment :', e);
  }
};

// E2EE v4 (P5, §13.4) : mise à niveau proposée à CHAQUE ouverture d'un compte v3, pas imposée. L'utilisateur
// accepte sur l'écran de déverrouillage, AVANT de saisir son PIN (même principe que la bascule vers Synco Extension
// dans V4Gate) : le PIN déverrouille, puis ouvre une dernière fois les clés v3, remises à V4MigrationDialog
// (v3MigrationHandoff.ts) qui continue sans le redemander. Le PIN n'est jamais gardé. Refusée : la proposition
// revient au lancement suivant, et reste dans Paramètres › Appareils.
const v4Offer = ref<'offered' | 'accepted' | 'dismissed'>('offered');
// E2EE v5 ouverte : cette proposition s'efface, la fenêtre de migration (V5MigrationDialog) enchaîne v3 → v4 → v5 après le
// déverrouillage. Le calendrier est donc lu avant.
const e2eeMigration = useE2eeMigration();
watch(() => user.value?.id, (id) => { if (id && user.value?.pinSalt) void e2eeMigration.refresh(); }, { immediate: true });
const showV4Offer = computed(() => pinScheme.value === 'v3' && isUnlockMode.value && v4Offer.value !== 'dismissed' && !e2eeMigration.open.value);

const startV4Migration = async (typedPin: string) => {
  const u = user.value;
  const later = "La mise à niveau n'a pas pu démarrer. Vous la retrouverez dans Paramètres › Appareils.";
  // Clé de signature : créée juste avant par migrateSigningKeyIfNeeded pour les comptes v3 qui ne l'avaient pas.
  if (!u?.pinSalt?.startsWith(SALT_V3_PREFIX) || !u.encryptedSignPrivateKey || !u.signKeyIv || !u.publicSignKey) {
    toast.show(later, 'info', 8000);
    return;
  }
  try {
    handOffV3Migration(await openV3IdentityForMigration(typedPin, u.pinSalt, sealedFrom(u), fetchWrapSecret));
  } catch (e) {
    console.warn('[E2EE v4] migration proposée à l\'ouverture :', e);
    toast.show(later, 'info', 8000);
  }
};

const press = (num: string) => {
  if (pin.value.length < pinMaxLength.value) {
    pin.value += num;
    if (window.navigator.vibrate) window.navigator.vibrate(10);

    // Auto-submit at 4 digits on unlock only (legacy and v3 both use 4
    // digits there) — never during setup/reset, where a manual tap gives
    // the user one guaranteed beat to notice a typo before it becomes their
    // new PIN with no undo. v2 never auto-submits (existing behavior).
    const autoSubmit = isUnlockMode.value && (pinScheme.value === 'legacy' || pinScheme.value === 'v3');
    if (autoSubmit && pin.value.length === 4) {
      setTimeout(() => submit(), 50);
    }
  }
};

const submit = async () => {

  pinLoading.value = true;

  try {

    if (isResettingPIN.value) {
      // Mode réinitialisation : créer de nouvelles clés — toujours en v3,
      // quel que soit le schéma précédent du compte.
      const E2EEThings = await setupFirstTimeSecurityV3(pin.value);

      const res = await sfetch('/api/users/me/resetE2EE', {
        method: 'POST',
        body: JSON.stringify(E2EEThings)
      });

      if (res.ok) {
        await refetchUser();
        // FC4 §2 : déjà générée par setupFirstTimeSecurityV3 ci-dessus
        // (masterKey disponible sur place) — juste envoyée au serveur.
        await sfetch('/api/users/me/signKey', {
          method: 'PATCH',
          body: JSON.stringify({
            publicSignKey: E2EEThings.publicSignKey,
            encryptedSignPrivateKey: E2EEThings.encryptedSignPrivateKey,
            signKeyIv: E2EEThings.signKeyIv,
          }),
        }).catch(() => {});
        isResettingPIN.value = false;
        const response = await res.json();
        toast.show(response.message || 'PIN réinitialisé.', 'warning', 10000);
        pin.value = '';
      } else {
        const err = (await res.json()).error;
        toast.show(err || 'Erreur lors de la réinitialisation', 'error');
        isResettingPIN.value = false; // Réinitialiser le mode même en cas d'erreur
        pin.value = '';
      }
      return;
    }

    if (pinSetup.value) {

      debugLog('Connection...');

      if (!user.value?.pinSalt || !user.value?.encryptedPrivateKey || !user.value?.keyIv) return;

      if (pinScheme.value === 'v3') {
        try {
          await unlockSecurityV3(
            pin.value, user.value.pinSalt, user.value.encryptedPrivateKey, user.value.keyIv,
            fetchWrapSecret,
            { encryptedSignPrivateKey: user.value.encryptedSignPrivateKey, signKeyIv: user.value.signKeyIv }
          );
          // Salt toujours v3 ici (branche pinScheme === 'v3') : pas de
          // nouveau round-trip verifier, fetchWrapSecret suffit.
          await migrateSigningKeyIfNeeded(pin.value, user.value.pinSalt);
          if (v4Offer.value === 'accepted' && !e2eeMigration.open.value) await startV4Migration(pin.value);
          pin.value = '';
        } catch (e: any) {
          pin.value = '';
          if (e?.locked) {
            startLockoutCountdown(e.retryAfterSeconds);
            toast.show(`Trop de tentatives. Réessayez dans ${formatDuration(e.retryAfterSeconds)}.`, 'error', 8000);
          } else {
            toast.show('Code PIN incorrect', 'error');
          }
        }
      } else {
        // legacy / v2 : chemin inchangé, entièrement côté client.
        const success = await unlockSecurity(pin.value, user.value.pinSalt, user.value.encryptedPrivateKey, user.value.keyIv);

        if (!success) {
          toast.show('Code PIN incorrect', 'error');
          pin.value = '';
        } else {
          // Compte legacy : migration transparente vers le schéma v3 (audit
          // FC2). Un échec n'empêche pas l'usage, la migration sera retentée
          // au prochain déverrouillage.
          if (pinScheme.value === 'legacy') {
            try {
              const migrated = await rewrapLegacyPrivateKeyV3(pin.value, user.value.pinSalt, user.value.encryptedPrivateKey, user.value.keyIv);
              const res = await sfetch('/api/users/me/pin/migrate', { method: 'POST', body: JSON.stringify(migrated) });
              if (res.ok) await refetchUser();
            } catch (e) {
              console.warn('[E2EE] Migration du PIN vers v3 impossible pour le moment :', e);
            }
          }
          // FC4 §2 : utilise le salt courant, qui est déjà v3 si la
          // migration ci-dessus vient de réussir (refetchUser), encore
          // legacy sinon — migrateSigningKeyIfNeeded gère les deux.
          if (user.value?.pinSalt) {
            await migrateSigningKeyIfNeeded(pin.value, user.value.pinSalt);
          }
          pin.value = '';
        }
      }

    }
    else {

      const E2EEThings = await setupFirstTimeSecurityV3(pin.value);

      const res = await sfetch('/api/users/me/initE2EE', {
        method: 'POST',
        body: JSON.stringify(E2EEThings)
      });

      if (res.ok) {
        await refetchUser();
        // FC4 §2 — voir la branche de réinitialisation ci-dessus.
        await sfetch('/api/users/me/signKey', {
          method: 'PATCH',
          body: JSON.stringify({
            publicSignKey: E2EEThings.publicSignKey,
            encryptedSignPrivateKey: E2EEThings.encryptedSignPrivateKey,
            signKeyIv: E2EEThings.signKeyIv,
          }),
        }).catch(() => {});
        pinLoading.value = false;
        pin.value = '';
      }
      else {
        toast.show('Une erreur est survenue lors de l\'initialisation du code pin.', 'error');
      }

    }

    // Après tout déverrouillage : la clé publique servie doit correspondre à
    // la clé privée, sinon on reverrouille (audit FC1 §4).
    if (privateKey.value) {
      await assertOwnPublicKeyMatches(user.value?.publicKey, privateKey.value);
    }

  } catch (e) {
    if (e instanceof OwnKeyMismatchError) {
      lockSecurity();
      toast.show("Alerte de sécurité : la clé publique fournie par le serveur ne correspond pas à votre clé privée. Le chiffrement reste verrouillé ; contactez votre administrateur.", 'error', 20000);
    } else {
      toast.show('Erreur de déchiffrement', 'error');
    }
  } finally {
    pinLoading.value = false;
    window.removeEventListener('keydown', handleInput);
  }

}

const showResetConfirm = ref<boolean>(false);
// Étapes : 'warn' (avertissement + confirmations) → 'code' (code reçu par email).
const resetStep = ref<'warn' | 'code'>('warn');
const resetAckLoss = ref<boolean>(false);
const resetAckIrreversible = ref<boolean>(false);
const resetTyped = ref<string>('');
const resetCode = ref<string>('');
const resetBusy = ref<boolean>(false);
// Sans accent : tapable sur tous les claviers. La saisie est comparée sans accents ni casse (« réinitialiser » passe aussi).
const RESET_PHRASE = 'REINITIALISER';
const normalizePhrase = (s: string) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();

const canSendResetCode = computed(() =>
  resetAckLoss.value && resetAckIrreversible.value &&
  normalizePhrase(resetTyped.value) === RESET_PHRASE && !resetBusy.value
);

const closeResetPopup = () => {
  showResetConfirm.value = false;
  resetStep.value = 'warn';
  resetAckLoss.value = false;
  resetAckIrreversible.value = false;
  resetTyped.value = '';
  resetCode.value = '';
};

const pinForgot = () => {
  closeResetPopup();
  showResetConfirm.value = true;
};

const sendResetCode = async () => {
  if (!canSendResetCode.value) return;
  resetBusy.value = true;
  try {
    const res = await sfetch('/api/users/me/pin/reset/request', { method: 'POST' });
    if (res.ok) {
      resetStep.value = 'code';
      toast.show('Un code de confirmation vous a été envoyé par email.', 'info', 8000);
    } else {
      toast.show((await res.json().catch(() => ({}))).error || "Impossible d'envoyer le code", 'error');
    }
  } finally {
    resetBusy.value = false;
  }
};

const resetPIN = async () => {
  if (!/^\d{6}$/.test(resetCode.value) || resetBusy.value) return;
  resetBusy.value = true;
  try {
    const res = await sfetch('/api/users/me/pin/reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ code: resetCode.value }),
    });
    if (!res.ok) {
      toast.show((await res.json().catch(() => ({}))).error || 'Code incorrect', 'error');
      resetCode.value = '';
      return;
    }
    const body = await res.json().catch(() => ({}));
    v5Reset.value = await httpV4Api.v5Status().then(s => s.enabled === true, () => false);
    closeResetPopup();
    isResettingPIN.value = true;
    pin.value = '';
    // L'API de dev accepte un code de test (NODE_ENV=development) : on le dit clairement.
    if (body.dev) toast.show(body.message || 'Mode développement : code de test accepté.', 'warning', 8000);
    else toast.show(v5Reset.value ? 'E-mail validé. Créez vos nouvelles clés de chiffrement.' : 'Email validé. Veuillez définir un nouveau code PIN', 'info');
  } finally {
    resetBusy.value = false;
  }
};

const handleInput = (e: KeyboardEvent) => {
  // V4Gate gère son propre clavier : sans cette garde, Entrée lancerait ici
  // la création d'un compte v3.
  if (v4GateMode.value) return;
  if (e.key >= '0' && e.key <= '9') press(e.key);
  else if (e.key === 'Enter' && canSubmitPin.value) submit();
  else if (e.key === 'Backspace') pin.value = pin.value.slice(0, -1);
}
// Progression du tout premier chargement (écran affiché avant même le PIN,
// v-if="pinLoading || !user" dans le template) — étapes pondérées à la main
// plutôt qu'un vrai pourcentage d'octets transférés, qui n'a pas de sens ici
// (peu de requêtes, surtout de la latence réseau/Keycloak).
const bootProgress = ref(0);
// Libellé affiché en bas du loader : ce qui est en cours de chargement.
const bootStatus = ref('Démarrage…');

const finishAuthInit = async () => {
  // init.run() lance 3 requêtes en parallèle (user, orgs, org ouverte) —
  // sans ça la barre restait figée à 50% pendant tout ce temps puis sautait
  // d'un coup à 85%. On avance plutôt à chaque requête qui termine, dans
  // l'ordre où elles arrivent (pas forcément 1-2-3).
  let completedInitSteps = 0;
  bootStatus.value = 'Chargement de votre profil…';
  const pending = new Set(['user', 'orgs', 'openedOrg']);
  const labels: Record<string, string> = {
    user: 'Chargement de votre profil…',
    orgs: 'Chargement de vos organisations…',
    openedOrg: "Chargement de l'espace ouvert…"
  };
  await init.run((done) => {
    pending.delete(done);
    const next = pending.values().next().value;
    if (next) bootStatus.value = labels[next] ?? bootStatus.value;
    completedInitSteps++;
    bootProgress.value = 50 + (completedInitSteps / 3) * 35;
  });
  // Compte banni : l'API a refusé chaque requête d'init, il n'y a ni
  // utilisateur ni organisation à attendre. Ouvrir le pair P2P et la présence
  // pour un compte qui n'a plus le droit d'être joint n'aurait aucun sens.
  if (banned.value || appOutdated.value) {
    bootProgress.value = 100;
    return;
  }

  bootStatus.value = 'Finalisation…';
  await waitFor(() => user.value !== null);
  // Bureau : retenir le prénom pour l'accueil de la prochaine connexion (« Bon retour, … »).
  if (isTauri) rememberDesktopAccount(user.value);
  bootProgress.value = 90;
  bootStatus.value = 'Connexion sécurisée…';
  await initPeer();
  bootProgress.value = 95;
  useAppPresence();
  void useDiscordPresence();
  bootProgress.value = 100;
};

/**
 * Clé de la page de premier niveau. Les pages « overlay » (SAV, admin) gardent l'URL complète : la liste et le
 * détail d'un ticket glissent l'un sur l'autre. Une organisation, elle, n'est recréée que quand on en change :
 * avec l'URL complète, chaque clic sur un salon recréait tout OrgLayout (rechargement, sockets, pairs,
 * notifications) et rejouait son animation d'ouverture.
 */
const pageKey = (r: RouteLocationNormalizedLoaded) =>
  r.meta?.overlay ? r.fullPath : `${String(r.matched[0]?.path ?? r.path)}|${String(r.params.orgId ?? '')}`;

let tauriLoginAbort: AbortController | null = null;

/** « Annuler » pendant l'attente du navigateur : retour à l'écran de connexion, sans message d'erreur. */
const cancelTauriLogin = () => {
  tauriLoginAbort?.abort();
};

const handleTauriLogin = async () => {
  tauriLoginLoading.value = true;
  tauriLoginError.value = null;
  const abort = new AbortController();
  tauriLoginAbort = abort;

  try {
    const failure = await loginWithSystemBrowser(abort.signal);
    if (abort.signal.aborted) return;
    authenticated.value = !failure;

    if (!failure) {
      // bootstrap() a pu déjà pousser bootProgress vers 100 (tentative
      // d'auto-connexion échouée, cf. branche isTauri && !authenticated) —
      // sans ce reset, finishAuthInit() partirait de 100 pour retomber vers
      // 50-85, donc la barre reculerait visuellement après le clic.
      bootProgress.value = 50;
      await finishAuthInit();
    } else {
      tauriLoginError.value = failure;
    }
  } catch (error) {
    console.error('Error during Tauri login:', error);
    tauriLoginError.value = 'exchange';
  } finally {
    if (tauriLoginAbort === abort) tauriLoginAbort = null;
    tauriLoginLoading.value = false;
  }
};

const bootError = ref<boolean>(false);
const bootLoading = ref<boolean>(false);

// `silent`: utilisé par le polling automatique en arrière-plan (voir plus
// bas) pour retenter le vrai bootstrap sans spammer un toast d'erreur à
// chaque tentative infructueuse — seul le clic manuel sur "Réessayer" doit
// notifier l'échec.
const bootstrap = async (options?: { silent?: boolean }) => {
  const silent = options?.silent ?? false;

  bootError.value = false;
  bootLoading.value = true;
  bootProgress.value = 5;
  bootStatus.value = 'Connexion au serveur…';

  try {
    const res = await fetch(`${import.meta.env.VITE_API_URL}/health`);
    debugLog('[boot] health check status:', res.status);
    if (!res.ok) {
      bootError.value = true;
      if (!silent) toast.show('Api error', 'error', 10000);
      return;
    }
    bootProgress.value = 25;

    bootStatus.value = 'Authentification auprès de Keycloak…';
    debugLog('[boot] calling initKC...');
    authenticated.value = await initKC();
    authChecked.value = true;
    debugLog('[boot] initKC done, authenticated =', authenticated.value);
    bootProgress.value = 50;

    if (authenticated.value) {
      await finishAuthInit();
    } else {
      bootProgress.value = 100;
    }

    window.addEventListener('keydown', handleInput);

    const initSound = () => {
      SoundService.init();
      window.removeEventListener('click', initSound);
      window.removeEventListener('keydown', initSound);
    };
    window.addEventListener('click', initSound);
    window.addEventListener('keydown', initSound);
  } catch (error) {
    console.error('Error in bootstrap:', error);
    bootError.value = true;
    if (!silent) toast.show('Une erreur est survenue lors de l’initialisation.', 'error', 10000);
  } finally {
    bootLoading.value = false;
  }
};

// Polling silencieux pendant que l'écran d'erreur est affiché : toutes les
// 4s, on sonde /health sans notification. Dès que le serveur répond, on
// relance le vrai bootstrap() avec une transition (roue qui tourne, puis
// check) au lieu de faire disparaître l'écran d'erreur d'un coup sec.
const AUTO_RETRY_INTERVAL_MS = 4000;
const RECONNECT_TRANSITION_MS = 700;
let autoRetryTimer: ReturnType<typeof setInterval> | null = null;
const reconnectStatus = ref<'offline' | 'reconnecting' | 'success'>('offline');

const stopAutoRetry = () => {
  if (autoRetryTimer) {
    clearInterval(autoRetryTimer);
    autoRetryTimer = null;
  }
};

const probeServerHealth = async (): Promise<boolean> => {
  try {
    const res = await fetch(`${import.meta.env.VITE_API_URL}/health`);
    return res.ok;
  } catch {
    return false;
  }
};

// Partagée entre le polling silencieux et le clic manuel sur "Réessayer" :
// dans les deux cas, on veut d'abord voir tourner la roue (reconnecting),
// puis soit le check de succès (avant de repasser, en fondu, sur le loader),
// soit — en cas d'échec — revenir direct à "offline" (le watch(bootError)
// ci-dessous s'en charge).
const runReconnectAttempt = async (silent: boolean) => {
  stopAutoRetry();
  reconnectStatus.value = 'reconnecting';
  await bootstrap({ silent });

  if (bootError.value) {
    return;
  }

  reconnectStatus.value = 'success';
  await new Promise((resolve) => setTimeout(resolve, RECONNECT_TRANSITION_MS));
  reconnectStatus.value = 'offline';
};

const attemptSilentReconnect = async () => {
  if (!(await probeServerHealth())) return;
  await runReconnectAttempt(true);
};

// Le clic manuel passe par le même va-et-vient "reconnecting -> succès/échec"
// que le polling automatique, plutôt que de juste faire tourner le bouton
// sans que le reste de l'écran ne bouge.
const manualRetry = () => runReconnectAttempt(false);

// bootError passe à true : l'écran d'erreur est directement dans son état
// stable "offline" (déjà tout en place, pas d'anim d'entrée à part le fondu
// logo <-> écran d'erreur porté par le <Transition name="boot-fade"> du
// template) et le polling silencieux démarre.
watch(bootError, (isError) => {
  stopAutoRetry();
  if (!isError) return;

  reconnectStatus.value = 'offline';
  autoRetryTimer = setInterval(attemptSilentReconnect, AUTO_RETRY_INTERVAL_MS);
});

onUnmounted(stopAutoRetry);

const { initFavicon } = useFavicon();

// Hauteur de la colonne bas-droite (tâches + transferts), lue par les toasts
// pour s'afficher au-dessus plutôt que par-dessus.
const brDockEl = ref<HTMLElement | null>(null);
let brDockObserver: ResizeObserver | null = null;
onMounted(() => {
  if (!brDockEl.value) return;
  brDockObserver = new ResizeObserver(([entry]) => {
    const h = Math.round(entry?.contentRect.height ?? 0);
    document.documentElement.style.setProperty('--br-dock-h', h ? `${h + 12}px` : '0px');
  });
  brDockObserver.observe(brDockEl.value);
});
onUnmounted(() => brDockObserver?.disconnect());

// ── Lever la colonne bas-droite ───────────────────────────────────────
// La colonne recouvre ce qui est cliquable en bas à droite de la vue : zone
// de saisie des messages (salons, MP, threads), corbeille du glisser-déposer
// (fichiers, notes, tâches), sélecteur d'emoji… Ces éléments portent
// `data-br-obstacle` :
//  - sans valeur : la colonne se lève de leur hauteur quand le pointeur passe
//    dessus sous la colonne (« comme pour cliquer derrière »), ou quand ils ont
//    le focus (on tape un message), et reste levée tant que le pointeur est
//    sur la colonne elle-même ;
//  - "always" : tant qu'ils sont affichés sous la colonne (corbeille pendant
//    un glisser, sélecteur d'emoji ouvert).
// Le décalage passe par --br-lift, lu aussi par les toasts.
let brLift = 0;
let brLiftFrame = 0;
let brPointer: { x: number; y: number; target: EventTarget | null } | null = null;

function computeBrLift(): number {
  const dock = brDockEl.value;
  if (!dock || isLittleScreen.value) return 0;
  // Pointeur sur la colonne (ou un toast) : on ne bouge pas, sinon elle
  // fuirait sous la souris.
  const target = brPointer?.target as Element | null;
  if (target instanceof Element && (dock.contains(target) || target.closest('[data-br-toasts]'))) return brLift;

  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const dockRect = dock.getBoundingClientRect();
  // Bord gauche de ce qu'occupe la colonne (au moins la largeur d'un panneau, pour les toasts).
  const zoneLeft = Math.min(dockRect.width ? dockRect.left : Infinity, window.innerWidth - rem - 25 * rem) - 16;
  const bottom = window.innerHeight - rem;
  const focused = document.activeElement;

  let lift = 0;
  for (const el of document.querySelectorAll<HTMLElement>('[data-br-obstacle]')) {
    if (dock.contains(el)) continue; // zone de saisie d'une tâche ouverte dans le dock
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right < zoneLeft || r.top >= bottom) continue;
    const active = el.dataset.brObstacle === 'always'
      || (!!focused && el.contains(focused))
      || (!!brPointer && brPointer.x >= Math.max(r.left, zoneLeft) && brPointer.x <= r.right && brPointer.y >= r.top - 8 && brPointer.y <= r.bottom);
    if (active) lift = Math.max(lift, bottom - r.top + 8);
  }
  return Math.max(0, Math.round(lift));
}

function scheduleBrLift() {
  if (brLiftFrame) return;
  brLiftFrame = requestAnimationFrame(() => {
    brLiftFrame = 0;
    const next = computeBrLift();
    if (next === brLift) return;
    brLift = next;
    document.documentElement.style.setProperty('--br-lift', `${next}px`);
  });
}

const onBrPointer = (e: PointerEvent | DragEvent | MouseEvent) => {
  brPointer = { x: e.clientX, y: e.clientY, target: e.target };
  scheduleBrLift();
};
const onBrPointerLeave = () => {
  brPointer = null;
  scheduleBrLift();
};
// Après un clic ou une touche, la vue a pu ouvrir ou fermer un obstacle
// (sélecteur d'emoji, corbeille) : on remesure après son rendu.
const onBrLater = () => setTimeout(scheduleBrLift, 0);
const brLiftEvents: [string, EventListener][] = [
  ['pointermove', onBrPointer as EventListener],
  ['dragover', onBrPointer as EventListener],
  ['click', onBrLater],
  ['keyup', onBrLater],
  ['focusin', onBrLater],
  ['focusout', onBrLater],
  ['input', onBrLater],
  ['dragend', () => setTimeout(scheduleBrLift, 350)],
  ['drop', () => setTimeout(scheduleBrLift, 350)],
  ['resize', scheduleBrLift]
];
onMounted(() => {
  brLiftEvents.forEach(([name, fn]) => window.addEventListener(name, fn, { passive: true, capture: true }));
  document.documentElement.addEventListener('pointerleave', onBrPointerLeave);
});
onUnmounted(() => {
  brLiftEvents.forEach(([name, fn]) => window.removeEventListener(name, fn, { capture: true }));
  document.documentElement.removeEventListener('pointerleave', onBrPointerLeave);
  cancelAnimationFrame(brLiftFrame);
});

onMounted(async () => {
  debugLog('[boot] onMounted start');

  // Favicon réactive : branchée avant bootstrap() pour que l'icône reflète
  // le compteur de non-lus dès le premier chargement des notifications.
  initFavicon();

  // Le premier rendu réel de l'app a été commité au DOM (on est dans
  // onMounted), mais on attend un vrai cycle de peinture (nextTick + rAF)
  // avant de retirer l'écran de démarrage statique (index.html), pour ne
  // jamais laisser transparaître un rendu non stylé en dessous.
  try {
    await nextTick();
    requestAnimationFrame(() => {
      document.getElementById('boot-loader')?.remove();
    });
  } catch (e) {
    document.getElementById('boot-loader')?.remove();
  }

  await bootstrap();
});

</script>

<template>

  <div class="w-screen h-[100dvh] relative flex flex-col overflow-hidden">

    <!-- shrink-0 + branches en flex-1 min-h-0 (et non h-full) : avec h-full, la zone de l'app faisait 100 % de
         la hauteur EN PLUS des 36 px de la barre de titre Tauri. Tout dépassait vers le bas (UserCard
         « dans le sol »), et un focus ou un scrollIntoView (ouverture d'un salon…) faisait défiler ce conteneur
         overflow-hidden, cachant puis réaffichant la barre de titre. -->
    <!-- Au-dessus de tout ce qui est téléporté dans <body> (fenêtres, popups, calques plein écran, z ≤ ~3000) :
         la barre de titre reste visible et cliquable (déplacer, réduire, fermer) quoi qui soit ouvert. -->
    <div class="w-full shrink-0 relative z-[100000]">
      <TopBar />
    </div>

    <!-- Monté même avant l'authentification, pour pouvoir afficher les
         erreurs de démarrage (health check, initKC) via un toast plutôt
         qu'un alert() natif. -->
    <Notifications />
    <!-- Colonne bas-droite : tâches ouvertes (TaskPanelDock) puis transferts.
         Ils s'empilent dans la hauteur au lieu de se recouvrir ; les toasts
         se placent au-dessus grâce à --br-dock-h (Notifications.vue). Même
         z-index que l'ancien TransfersPanel : sous les Popup (z-2000).
         --br-lift la lève au-dessus de ce qui est cliquable dessous. -->
    <div
      ref="brDockEl"
      class="fixed bottom-[calc(1rem+var(--br-lift,0px))] right-4 z-[1500] flex flex-col items-end gap-3 max-h-[calc(100dvh-5rem-var(--br-lift,0px))] pointer-events-none transition-[bottom] duration-300 ease-out"
    >
      <!-- Seulement après le code PIN (E2EEUnloked) : avant, le dock montrait déjà les conversations et les tâches
           (titres, bulles « en attente »), et sa synchro tournait sur une session verrouillée. -->
      <TaskPanelDock v-if="authenticated && user && E2EEUnloked && !appOutdated" />
      <WhiteboardDockBar v-if="authenticated && user && E2EEUnloked && !appOutdated" />
      <AgentDockColumn v-if="authenticated && user && E2EEUnloked && !appOutdated" />
      <TransfersPanel />
    </div>
    <!-- Tableaux blancs personnels : raccourci Ctrl/Cmd+Maj+B et fenêtre flottante (après le PIN, comme le dock). -->
    <WhiteboardHost v-if="authenticated && user && E2EEUnloked && !appOutdated" />
    <!-- Multi-outil : maintenir Maj fait monter la barre d'actions rapides (tâche, évènement, IA, tableau blanc). -->
    <MultiToolBar v-if="authenticated && user && E2EEUnloked && !appOutdated" />
    <ConnectionStatusBanner />
    <RateLimitOverlay />
    <AiGatewayConsent />

    <!-- App trop ancienne pour ce serveur (D59) : avant tout le reste, l'API refuse déjà chaque requête. -->
    <div v-if="appOutdated" class="flex-1 min-h-0 w-full">
      <OutdatedAppScreen />
    </div>

    <!-- Compte banni : prioritaire sur tout le reste. Un compte banni ne
         charge jamais `user` (l'API refuse chaque requête, cf. banMiddleware
         côté synco_api), donc sans cette branche en premier l'utilisateur
         resterait bloqué sur l'écran de chargement sans explication — et s'il
         est banni en cours de session, cet écran remplace immédiatement
         l'app. Il arrive donc bien avant l'écran de code PIN. -->
    <div v-else-if="banned" class="flex-1 min-h-0 w-full">
      <!-- PC123 : la seule page qu'un compte banni peut ouvrir est « Mes données » (droit d'accès, d'export et d'effacement). -->
      <RouterView v-if="bannedShowsRoute" />
      <BannedScreen v-else />
    </div>

    <!-- Écran de connexion Tauri (bureau) : authenticated est déjà à false
         ici, mais tant que l'utilisateur n'a pas cliqué "Se connecter" on
         reste sur ce bouton plutôt que le loader ci-dessous. -->
    <div v-else-if="isTauri && authChecked && !authenticated" class="flex-1 min-h-0 w-full">
      <DesktopLogin :loading="tauriLoginLoading" :error="tauriLoginError" @login="handleTauriLogin" @cancel="cancelTauriLogin" />
    </div>

    <!-- Fenêtre de démarrage : soit le loader (logo + barre de progression),
         soit l'écran "connexion impossible" — un seul <Transition> partagé
         entre les deux pour un fondu fluide au lieu du coup sec d'un
         v-if/v-else-if séparé. Même garde qu'avant (!authenticated || !user) :
         bootError ne peut redevenir true qu'avant d'atteindre l'app (cf.
         bootstrap()/attemptSilentReconnect), jamais une fois dedans. -->
    <div v-else-if="!authenticated || !user" class="flex-1 min-h-0 w-full bg-(--bg3)">
      <Transition name="boot-fade" mode="out-in">
        <ConnectionErrorScreen
          v-if="bootError || reconnectStatus !== 'offline'"
          key="boot-error"
          :status="reconnectStatus"
          :loading="bootLoading"
          @retry="manualRetry"
        />
        <div
          v-else
          key="boot-loading"
          class="h-full w-full flex flex-col items-center justify-center p-6 select-none animate-app-reveal"
        >
          <Loader :progress="bootProgress" :status="bootStatus" />
        </div>
      </Transition>
    </div>

    <div v-else class="flex-1 min-h-0 w-full relative">

      <CallOverlay />
      <UserProfile :isOpen="isProfileOpen" :profileUser="profileUser" @close="closeProfile"
        @send-message="handleSendMessageFromProfile" />

      <!-- Fondu croisé (pas out-in) : l'écran qui part s'efface PAR-DESSUS celui qui arrive, sans passer par le noir -->
      <Transition name="page-lock" appear>

        <div v-if="E2EEUnloked && !pinLoading" class="w-full h-full relative" key="app">

          <!-- Une fois déverrouillé, les données d'org sont presque toujours déjà
               chargées (elles se chargent en parallèle depuis avant l'écran PIN) ;
               ce court instant d'attente reste discret plutôt que de réafficher
               le plein écran logo+barre, qui donnait l'impression d'un rechargement. -->
          <Transition name="boot-cross">
            <div v-if="isLoaded" id="app-pages" class="w-full h-full relative overflow-hidden animate-app-reveal" :class="orgNav && `org-nav-${orgNav}`" key="loaded">
              <!-- Transition "push" (src/style.css) : une route dont le
                   meta.overlay est vrai (/root, /support, /support-panel…)
                   glisse depuis la droite et recouvre la page du dessous au
                   lieu de la remplacer instantanément. mode par défaut (pas
                   out-in) : l'ancienne et la nouvelle page coexistent dans
                   le DOM pendant la transition — nécessaire pour l'effet de
                   recouvrement, voir le commentaire sur .overlay-page. -->
              <RouterView v-slot="{ Component, route: matchedRoute }">
                <Transition name="push">
                  <component
                    :is="Component"
                    :key="pageKey(matchedRoute)"
                    :class="{ 'overlay-page': matchedRoute.meta?.overlay }"
                  />
                </Transition>
              </RouterView>
            </div>

            <!-- Même écran que le démarrage : on ne change pas d'indicateur entre la connexion et l'app -->
            <div v-else class="w-full h-full" key="loading">
              <Loader :progress="100" status="Chargement de vos espaces…" />
            </div>
          </Transition>

          <!-- Suggestion de Synco Extension (appareil protégé par le seul PIN local), une fois l'app affichée -->
          <ExtensionSuggestion v-if="isLoaded" />

          <!-- Mise à jour de l'app desktop (tauri-plugin-updater), inerte hors Tauri -->
          <UpdateAvailable v-if="isLoaded" />

          <!-- Version minimale de l'app publiée par l'API (PC107) : bandeau non bloquant -->
          <MinVersionBanner v-if="isLoaded" />

          <!-- Migration v3 → v4 acceptée sur l'écran de déverrouillage : reprend avec les clés déjà ouvertes -->
          <V4MigrationDialog v-if="isLoaded" takes-handoff />

          <!-- E2EE v5 : migration proposée à chaque déverrouillage tant que le compte n'y est pas passé -->
          <V5MigrationDialog v-if="isLoaded" />

        </div>

        <div class="w-full h-full" key="lock" v-else>

          <Transition name="fade" mode="out-in">
          <V4Gate v-if="v4GateMode" key="v4-gate" :mode="v4GateMode" />

          <div v-else-if="pinLoading" key="pin-loading"
            class="w-full h-full flex flex-col items-center justify-center bg-(--bg2) p-6 select-none animate-app-reveal">
            <SpinLoader />
          </div>

          <div v-else key="pin-form" class="w-full h-full flex flex-col items-center justify-center bg-(--bg2) p-6 select-none">

            <div class="mb-8 text-center max-w-lg">

              <div class="flex flex-col items-center gap-4 mb-3 pin-step pin-step-0">

                <img :src="theme === 'light' ? '/assets/logo/synco/light_banner_synco.svg' : '/banner.svg'" alt="Logo" class=" h-16" />

              </div>

              <h2 class="text-xl font-bold text-(--text) pin-step pin-step-1">
                {{ isResettingPIN ? 'Définissez un nouveau code PIN' : pinSetup ? 'Déverrouillez votre session' :
                  'Configurez votre accès sécurisé' }}
              </h2>

              <p v-if="!pinSetup || isResettingPIN" class="text-sm text-(--text2) mt-2 leading-relaxed pin-step pin-step-2">
                Ce code PIN est la clé de vos conversations. <br />
                <span class="text-amber-500/80 font-medium">S'il est perdu, elles resteront illisibles.</span>
                <br />
                <span class="text-(--text2)">Code à 4 chiffres.</span>
              </p>
              <p v-if="isResettingPIN" class="text-sm text-amber-500/80 mt-2 font-medium pin-step pin-step-2">
                Attention : vos anciens messages deviendront indéchiffrables.
              </p>

            </div>

            <!-- Compte v3 : passage au chiffrement multi-appareil proposé à chaque ouverture. Le PIN saisi ensuite
                 déverrouille ET sert à la migration : rien de plus à taper (startV4Migration). -->
            <div v-if="showV4Offer" class="w-full max-w-sm mb-8 rounded-xl border border-(--border-color) bg-(--bg) px-4 py-3.5 text-left pin-step pin-step-2">
              <template v-if="v4Offer === 'offered'">
                <p class="text-sm text-(--text)"><strong>Nouveau : chiffrement multi-appareil.</strong> Vos messages sur tous vos appareils, sans code PIN à retenir.</p>
                <p class="text-xs text-(--text2) mt-1">Les anciennes versions de l'application ne pourront plus ouvrir ce compte.</p>
                <div class="flex items-center gap-4 mt-3">
                  <button class="primary text-xs" @click="v4Offer = 'accepted'">Activer</button>
                  <button class="text-xs text-(--text2) hover:text-(--text) transition-colors" @click="v4Offer = 'dismissed'">Pas maintenant</button>
                </div>
              </template>
              <template v-else>
                <p class="text-sm text-(--text)"><i class="bi bi-check2 text-(--primary) mr-1" aria-hidden="true" />Saisissez votre code PIN une dernière fois : vous choisirez ensuite comment déverrouiller cet appareil.</p>
                <button class="text-xs text-(--text2) hover:text-(--text) transition-colors mt-2" @click="v4Offer = 'offered'">Annuler</button>
              </template>
            </div>

            <div v-if="pinMaxLength === 4" class="flex gap-4 mb-10 transition-transform duration-300 pin-step pin-step-3">

              <div v-for="i in 4" :key="i"
                class="w-14 h-18 border-2 rounded-2xl flex items-center justify-center text-2xl transition-all duration-150"
                :class="[
                  pin.length >= i
                    ? 'border-(--primary) bg-(--primary)/10 scale-105'
                    : 'border-(--border-color) bg-(--text)/5'
                ]">
                <div class="w-3 h-3 rounded-full transition-all duration-300"
                  :class="pin.length >= i ? 'bg-(--primary)' : 'bg-(--text)/10'" />
              </div>

            </div>

            <div v-else class="flex flex-wrap justify-center gap-2 mb-10 max-w-xs pin-step pin-step-3">

              <div v-for="i in MAX_PIN_LENGTH" :key="i"
                class="w-6 h-8 border-b-2 flex items-center justify-center text-xl transition-all duration-150"
                :class="[
                  pin.length >= i
                    ? 'border-(--primary)'
                    : 'border-(--border-color)'
                ]">
                <div v-if="pin.length >= i" class="w-2.5 h-2.5 rounded-full bg-(--primary)" />
              </div>

            </div>

            <div v-if="lockoutCountdown > 0" class="text-center mb-10 pin-step pin-step-4">
              <p class="text-amber-500 font-medium">Trop de tentatives incorrectes.</p>
              <p class="text-(--text2) text-sm mt-1">Réessayez dans {{ formatDuration(lockoutCountdown) }}</p>
            </div>

            <div v-else class="grid grid-cols-3 gap-4 max-w-xs w-full pin-step pin-step-4">

              <button v-for="num in [1, 2, 3, 4, 5, 6, 7, 8, 9]" :key="num" @click="press(num.toString())"
                class="h-16 default-primary border-none">
                {{ num }}
              </button>

              <button @click="pin = ''" class="default">
                EFFACER
              </button>

              <button @click="press('0')" class="h-16 default-primary border-none">
                0
              </button>

              <button @click="submit" class="primary" :disabled="!canSubmitPin">
                <span class="font-bold tracking-widest text-lg">OK</span>
              </button>

            </div>

            <button v-if="pinSetup && !isResettingPIN" @click="pinForgot"
              class="mt-10 text-xs font-bold uppercase tracking-widest text-(--text2) hover:text-(--primary) transition-colors pin-step pin-step-5">
              Code PIN oublié ?
            </button>

            <Popup :isOpen="showResetConfirm" @close="closeResetPopup">
              <template #title>Réinitialiser le code PIN</template>

              <template v-if="resetStep === 'warn'">
                <div class="rounded-lg border-2 border-red-500 bg-red-500/10 p-4">
                  <p class="text-red-500 font-bold text-base uppercase tracking-wide">
                    <i class="bi bi-exclamation-triangle-fill mr-1"></i> Action destructive et irréversible
                  </p>
                  <p class="text-(--text) text-sm mt-2">
                    Si vous réinitialisez votre code PIN, <strong>vous perdez définitivement tout votre historique</strong> :
                    <strong>tous les messages déjà envoyés et reçus deviendront illisibles</strong>, et personne, pas même nous, ne pourra les récupérer.
                  </p>
                </div>
                <p class="text-(--text2) text-xs mt-3">
                  Si vous pensez vous souvenir de votre code, annulez et réessayez plutôt que de réinitialiser.
                  Un code de confirmation sera envoyé à votre adresse email.
                </p>
                <label class="flex items-start gap-2 mt-4 text-sm text-(--text) cursor-pointer">
                  <input type="checkbox" v-model="resetAckLoss" class="mt-1" />
                  <span>Je comprends que tous mes anciens messages seront perdus.</span>
                </label>
                <label class="flex items-start gap-2 mt-2 text-sm text-(--text) cursor-pointer">
                  <input type="checkbox" v-model="resetAckIrreversible" class="mt-1" />
                  <span>Je comprends que cette action est irréversible.</span>
                </label>
                <p class="text-(--text2) text-xs mt-4">Tapez <strong class="text-red-500">{{ RESET_PHRASE }}</strong> pour confirmer :</p>
                <input v-model="resetTyped" type="text" @keydown.stop autocomplete="off" spellcheck="false" :placeholder="RESET_PHRASE"
                  class="w-full mt-1 rounded-md border border-(--border) bg-transparent px-3 py-2 text-sm" />
              </template>

              <template v-else>
                <p class="text-(--text) text-sm">
                  Saisissez le code à 6 chiffres envoyé à votre adresse email. Il expire dans 15 minutes.
                </p>
                <input v-model="resetCode" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code"
                  placeholder="000000" @keydown.stop @keyup.enter="resetPIN"
                  class="w-full mt-3 rounded-md border border-(--border) bg-transparent px-3 py-2 text-center text-xl tracking-[0.5em]" />
                <p class="text-amber-500 text-xs mt-3 font-medium">
                  Une fois le code validé, vos anciens messages seront définitivement perdus.
                </p>
                <button @click="sendResetCode" :disabled="resetBusy" class="mt-3 text-xs text-(--text2) hover:text-(--primary) underline">
                  Renvoyer un code
                </button>
              </template>

              <template #footer>
                <button @click="closeResetPopup" class="default">Annuler</button>
                <button v-if="resetStep === 'warn'" @click="sendResetCode" :disabled="!canSendResetCode" class="danger">Envoyer le code par email</button>
                <button v-else @click="resetPIN" :disabled="resetCode.length !== 6 || resetBusy" class="danger">Valider et réinitialiser</button>
              </template>
            </Popup>

          </div>
          </Transition>

        </div>

      </Transition>

    </div>

  </div>

</template>

<style scoped>

/* Écran PIN : au lieu d'un seul bloc qui apparaît d'un coup, chaque groupe
   (logo, titre, texte, pastilles, clavier, lien "oublié") entre en cascade
   — réutilise le keyframe app-reveal-in (global, style.css) avec un délai
   croissant par étape plutôt qu'une nouvelle animation par groupe. */
.pin-step {
  animation: app-reveal-in 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.pin-step-0 { animation-delay: 0ms; }
.pin-step-1 { animation-delay: 90ms; }
.pin-step-2 { animation-delay: 150ms; }
.pin-step-3 { animation-delay: 220ms; }
.pin-step-4 { animation-delay: 300ms; }
.pin-step-5 { animation-delay: 380ms; }

@media (prefers-reduced-motion: reduce) {
  .pin-step {
    animation: none;
  }
}

.boot-fade-enter-active,
.boot-fade-leave-active {
  transition: opacity 0.35s ease, filter 0.35s ease;
}
.boot-fade-enter-from,
.boot-fade-leave-to {
  opacity: 0;
  filter: blur(6px);
}

@media (prefers-reduced-motion: reduce) {
  .boot-fade-enter-active,
  .boot-fade-leave-active {
    transition: opacity 0.2s ease;
  }
  .boot-fade-enter-from,
  .boot-fade-leave-to {
    filter: none;
  }
}

</style>