<template>

  <main class="w-full h-full overflow-y-auto flex flex-col items-center bg-(--bg2) p-6 select-none">

    <div class="my-auto flex flex-col items-center text-center max-w-md">

      <img :src="theme === 'light' ? '/assets/logo/synco/light_banner_synco.svg' : '/banner.svg'" alt="Synco" class="h-12 mb-10" />

      <h1 class="text-xl font-bold text-(--text)">Mettez Synco à jour</h1>

      <p class="text-sm text-(--text) mt-3 leading-relaxed">
        Cette version ne peut plus se connecter. Vos messages et vos fichiers vous attendent dans la nouvelle.
      </p>

      <template v-if="desktop">
        <div v-if="installing" class="mt-8" role="status">
          <SpinLoader />
          <p class="text-sm text-(--text2) mt-3">{{ installLabel }}</p>
        </div>
        <template v-else>
          <button class="primary mt-8" :class="{ loader: checking }" :disabled="checking" @click="update">{{ failed ? 'Réessayer' : 'Mettre à jour' }}</button>
          <p v-if="failed" class="text-sm text-red-500 mt-4 leading-relaxed" role="alert">
            La mise à jour n'a pas pu être installée. Vérifiez votre connexion, ou réinstallez Synco.
          </p>
        </template>
      </template>
      <p v-else-if="mobile" class="text-sm text-(--text) mt-6 leading-relaxed">
        Installez la dernière version sur cet appareil, puis rouvrez l'application.
      </p>
      <button v-else class="primary mt-8" @click="reload">Recharger la page</button>

      <p class="text-xs text-(--text2) mt-8 tabular-nums">
        Version installée : {{ currentVersion }}<template v-if="requiredVersion"><br>Version requise : {{ requiredVersion }} ou plus récente</template>
      </p>

    </div>

  </main>

</template>

<script setup lang="ts">
/**
 * App trop ancienne pour ce serveur (E2EE v5, D59) : remplace toute l'app (App.vue). Web : recharger suffit ; bureau :
 * mise à jour intégrée (useAppUpdater) ; mobile : installation par l'utilisateur.
 */
import { Capacitor } from '@capacitor/core';
import { computed, onMounted, ref } from 'vue';
import isDesktopApp from '@/assets/isDesktopApp';
import SpinLoader from '@/components/SpinLoader.vue';
import useAppUpdater from '@/composables/useAppUpdater';
import useMinAppVersion from '@/composables/useMinAppVersion';
import useTheme from '@/composables/useTheme';
import { disconnectSocket } from '@/composables/useWSocket';

const { resolvedTheme: theme } = useTheme();
const { currentVersion, requiredVersion } = useMinAppVersion();
const { state, progress, checkNow, install, later } = useAppUpdater();

const desktop = isDesktopApp();
const mobile = Capacitor.isNativePlatform();
const checking = ref(false);
const failed = ref(false);

const installing = computed(() => state.value === 'downloading' || state.value === 'installing');
const installLabel = computed(() => state.value === 'installing'
  ? 'Installation, Synco va redémarrer…'
  : progress.value === null ? 'Téléchargement…' : `Téléchargement… ${Math.round(progress.value * 100)} %`);

async function update() {
  if (checking.value) return;
  failed.value = false;
  checking.value = true;
  try {
    if (state.value === 'error') later({ snooze: false });
    if (state.value === 'idle') await checkNow({ force: true });
  } finally {
    checking.value = false;
  }
  if (state.value === 'available') await install();
  failed.value = !installing.value;
}

const reload = () => window.location.reload();

// L'API refuse déjà la connexion : inutile de laisser la socket réessayer derrière cet écran.
onMounted(disconnectSocket);
</script>
