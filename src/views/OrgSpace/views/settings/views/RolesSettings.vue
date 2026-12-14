<template>
  <div class="flex flex-col md:flex-row h-full w-full bg-(--bg) overflow-hidden relative">
    
    <!-- Colonne Gauche : Liste des Rôles (Sidebar) -->
    <div data-setting="roles-list" class="w-full md:w-1/4 max-w-[320px] min-w-[280px] bg-(--bg2)/50 border-r border-(--border-color) flex flex-col h-full shrink-0">
      
      <!-- En-tête Sidebar avec Bouton Créer -->
      <div class="p-6 border-b border-(--border-color) flex items-center justify-between shrink-0">
        <div>
          <h1 class="text-xl font-bold text-(--text)">Rôles</h1>
          <p class="text-xs text-(--text2) mt-1">Gérez l'accès au workspace</p>
        </div>
        <button 
          @click="showCreateModal = true"
          class="primary !p-0 !w-8 !h-8 flex items-center justify-center shadow-sm"
          title="Créer un nouveau rôle"
        >
          <i class="bi bi-plus-lg text-lg" />
        </button>
      </div>

      <!-- Liste scrollable -->
      <div class="flex-1 overflow-y-auto p-4 flex flex-col gap-2 relative">
        <!-- Loading global -->
        <div v-if="loading && roles.length === 0" class="absolute inset-0 flex items-center justify-center">
          <div class="w-6 h-6 border-2 border-(--primary)/30 border-t-(--primary) rounded-full animate-spin" />
        </div>

        <div 
          v-for="(role, index) in roles" 
          :key="role.id"
          draggable="true"
          @dragstart="handleDragStart(index)"
          @dragenter="handleDragEnter(index)"
          @dragover.prevent
          @drop="handleDrop(index)"
          @dragend="handleDragEnd"
          @click="selectRole(role)"
          class="px-4 py-3 rounded-xl transition-all cursor-pointer flex items-center justify-between group border"
          :class="[
            selectedRoleId === role.id ? 'bg-(--primary)/10 border-(--primary)/20 shadow-sm' : 'border-transparent hover:bg-(--bg2)',
            dragOverRoleIndex === index ? 'border-t-2 border-t-(--primary) bg-(--bg2)/50' : '',
            draggedRoleIndex === index ? 'opacity-30' : ''
          ]"
        >
          <div class="flex items-center gap-2">
            <i class="bi bi-grip-vertical text-(--text2) opacity-30 group-hover:opacity-100 cursor-grab active:cursor-grabbing hidden sm:block" title="Glisser pour réorganiser" />
            <!-- Pastille de couleur ronde -->
            <div 
              class="w-3 h-3 rounded-full shrink-0 shadow-inner"
              :style="{ backgroundColor: role.color || '#6b7280' }"
            />
            <div class="flex flex-col pl-1">
              <span class="font-bold text-sm flex items-center gap-2" :class="selectedRoleId === role.id ? 'text-(--primary)' : 'text-(--text)'">
                {{ role.name }}
                <span v-if="role.name === 'OWNER'" class="text-[9px] font-black bg-(--text)/5 px-1.5 py-0.5 rounded text-(--text2) uppercase tracking-wider border border-(--border-color)">
                  Sys
                </span>
              </span>
              <span class="text-xs text-(--text2) mt-0.5">{{ role.memberCount }} membre{{ (role.memberCount || 0) !== 1 ? 's' : '' }}</span>
            </div>
          </div>
          <i class="bi bi-chevron-right text-xs transition-transform opacity-0 group-hover:opacity-100" :class="selectedRoleId === role.id ? 'opacity-100 translate-x-1 text-(--primary)' : 'text-(--text2)'" />
        </div>
      </div>
    </div>

    <!-- Colonne Droite : Configuration (Main Content) -->
    <div data-setting="roles-permissions" class="flex-1 flex flex-col h-full bg-(--bg) relative overflow-hidden">
      
      <template v-if="selectedRole">
        <!-- Header Rôle -->
        <div class="px-8 py-6 border-b border-(--border-color) shrink-0 flex items-end justify-between bg-(--bg)/95 backdrop-blur-sm z-10">
          <div>
            <div class="flex items-center gap-3 mb-1">
              <div class="w-4 h-4 rounded-full shadow-inner" :style="{ backgroundColor: selectedRole.color || '#6b7280' }" />
              <h2 class="text-2xl font-black text-(--text)">{{ selectedRole.name }}</h2>
            </div>
            <p class="text-sm text-(--text2)">
              Définissez ce que ce rôle peut faire dans l'organisation et, par défaut, dans les spaces.
            </p>

            <!-- Deux niveaux : l'organisation, et ce qui vaut par défaut dans chaque space -->
            <div class="flex flex-wrap items-center gap-3 mt-4">
              <div class="flex items-center gap-0.5 p-0.5 rounded-lg bg-(--bg2) border border-(--border-color)">
                <button
                  v-for="tab in SCOPE_TABS"
                  :key="tab.id"
                  @click="scopeTab = tab.id"
                  class="px-3 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1.5"
                  :class="scopeTab === tab.id && !searchQuery ? 'bg-(--bg) text-(--text) shadow-sm' : 'text-(--text2) hover:text-(--text)'"
                >
                  <i :class="tab.icon" />
                  {{ tab.label }}
                </button>
              </div>
            </div>

            <!-- Barre de recherche -->
            <div class="relative mt-3">
              <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs" />
              <input 
                type="search" 
                v-model="searchQuery"
                placeholder="Rechercher une permission..."
                class="pl-8 pr-4 py-2 bg-(--bg2) border border-(--border-color) rounded-lg text-sm text-(--text) outline-none focus:border-(--primary) w-64 transition-all placeholder-(--text2)/50"
              />
            </div>
          </div>
          
          <div class="flex items-center gap-3">
            <!-- Bouton Supprimer -->
            <button 
              v-if="selectedRole.name !== 'OWNER'"
              @click="deleteRole(selectedRole)"
              class="w-10 h-10 flex items-center justify-center text-red-400 bg-red-400/10 hover:bg-red-400/20 rounded-lg transition-colors"
              title="Supprimer le rôle"
            >
              <i class="bi bi-trash" />
            </button>
          </div>
        </div>

        <!-- Scrollable Content -->
        <div class="flex-1 overflow-y-auto p-8 relative bg-(--bg)">
          
          <!-- Loading state discret (overlay) lors de la re-sync -->
          <div v-if="loading" class="absolute top-4 right-4 z-20">
            <div class="w-4 h-4 border-2 border-(--primary)/30 border-t-(--primary) rounded-full animate-spin" />
          </div>

          <div class="max-w-3xl flex flex-col gap-10 pb-32">
            <p v-if="scopeTab === 'space' && !searchQuery" class="text-xs text-(--text2) leading-relaxed bg-(--bg2)/60 border border-(--border-color) rounded-xl px-4 py-3 -mb-4">
              <i class="bi bi-info-circle mr-1" />
              Valeurs par défaut dans tous les spaces et à l'accueil de l'organisation.
              Chaque space peut les redéfinir dans ses propres paramètres, onglet Permissions.
            </p>
            <template v-for="group in filteredPermissionGroups" :key="$p(group.name)">
              <div v-if="group.keys.length > 0" class="flex flex-col gap-4">
                
                <h3 class="text-xs font-black uppercase tracking-widest text-(--primary) border-b border-(--border-color) pb-2">
                  {{ $p(group.name) }}
                </h3>
                
                <div class="flex flex-col gap-1">
                  <div 
                    v-for="permKey in group.keys" 
                    :key="permKey" 
                    @click="togglePermission(selectedRole.id, permKey as Permission)"
                    class="flex items-center justify-between p-3 -mx-3 rounded-xl hover:bg-(--bg2)/50 transition-colors group/item cursor-pointer"
                  >
                    <div class="flex items-start gap-4">
                      <div class="w-8 h-8 rounded-lg bg-(--bg2) flex items-center justify-center border border-(--border-color) text-(--text2) mt-0.5">
                        <i :class="PERMISSION_REGISTRY[permKey as Permission].icon" />
                      </div>
                      <div class="flex flex-col">
                        <span class="font-bold text-sm text-(--text)">{{ PERMISSION_REGISTRY[permKey as Permission].label }}</span>
                        <span class="text-xs text-(--text2) mt-0.5 max-w-md leading-relaxed">
                          {{ PERMISSION_REGISTRY[permKey as Permission].description }}
                        </span>
                      </div>
                    </div>
                    
                    <!-- Switch Toggle -->
                    <button 
                      :disabled="isRoleLocked(selectedRole)"
                      class="relative w-11 h-6 rounded-full transition-colors focus:outline-none shrink-0 border border-black/10 pointer-events-none"
                      :class="[
                        getPermissionValue(selectedRole.id, permKey as Permission) === 'ALLOW' ? 'bg-(--primary)' : 'bg-(--bg2)',
                        isRoleLocked(selectedRole) ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                      ]"
                    >
                      <span 
                        class="absolute top-1 left-1 bg-white w-4 h-4 rounded-full transition-transform shadow-sm"
                        :class="getPermissionValue(selectedRole.id, permKey as Permission) === 'ALLOW' ? 'translate-x-5' : 'translate-x-0'"
                      />
                    </button>
                  </div>
                </div>

              </div>
            </template>
            
            <div v-if="filteredPermissionGroups.every(g => g.keys.length === 0)" class="py-12 text-center">
              <p class="text-(--text2) text-sm">Aucune permission ne correspond à "{{ searchQuery }}"</p>
            </div>
          </div>
        </div>

      </template>

      <!-- État vide -->
      <div v-else class="flex-1 flex flex-col items-center justify-center p-10 text-center relative z-0">
        <div class="absolute inset-0 flex items-center justify-center opacity-[0.02] pointer-events-none">
          <i class="bi bi-shield-lock" style="font-size: 20rem;" />
        </div>
        <div class="w-16 h-16 bg-(--bg2) border border-(--border-color) rounded-2xl flex items-center justify-center text-3xl mb-4 relative z-10">
          <i class="bi bi-shield-check text-(--primary)" />
        </div>
        <h3 class="text-xl font-bold text-(--text) relative z-10">Gestion des rôles</h3>
        <p class="text-sm text-(--text2) mt-2 max-w-sm relative z-10">
          Sélectionnez un rôle à gauche pour régler ce qu'il peut faire dans l'organisation et, par défaut, dans les spaces.
        </p>
      </div>

    </div>

    <!-- Barre de Sauvegarde (Sticky Footer) Globale -->
    <div 
      class="absolute bottom-0 left-0 right-0 border-t border-(--border-color) bg-(--bg)/90 backdrop-blur-md p-4 flex items-center justify-between transition-transform duration-300 z-50 shadow-2xl"
      :class="hasChanges ? 'translate-y-0' : 'translate-y-full opacity-0 pointer-events-none'"
    >
      <span class="text-sm font-semibold text-yellow-500 flex items-center gap-2 ml-6">
        <i class="bi bi-exclamation-triangle-fill" />
        Modifications non enregistrées
      </span>
      <div class="flex items-center gap-3 mr-6">
        <button 
          @click="resetChanges"
          :disabled="isSaving"
          class="px-4 py-2 text-sm font-semibold text-(--text2) hover:text-(--text) transition-colors"
        >
          Annuler
        </button>
        <button 
          @click="saveDefaults"
          :disabled="isSaving"
          class="primary flex items-center gap-2 shadow-lg"
        >
          <div v-if="isSaving" class="w-4 h-4 border-2 border-(--text)/30 border-t-white rounded-full animate-spin" />
          <span>Enregistrer les modifications</span>
        </button>
      </div>
    </div>

    <!-- Modal Création -->
    <Popup 
      :is-open="showCreateModal" 
      @close="showCreateModal = false"
    >
      <template #title>Créer un rôle</template>
      
      <div class="flex flex-col gap-5">
        <div>
          <label class="block text-xs font-bold uppercase tracking-wider text-(--text2) mb-2">Nom du rôle</label>
          <input 
            ref="nameInput"
            v-model="newRole.name" 
            type="text" 
            class="w-full bg-(--bg2) border border-(--border-color) rounded-lg px-4 py-2.5 text-sm text-(--text) font-semibold outline-none focus:border-(--primary)"
            placeholder="Ex: Designer, Externe..."
          />
        </div>
        
        <div>
          <label class="block text-xs font-bold uppercase tracking-wider text-(--text2) mb-2">Couleur</label>
          <div class="flex items-center gap-3">
            <!-- Selecteur natif stylisé via un wrapper -->
            <div class="relative w-10 h-10 rounded-full overflow-hidden shrink-0 cursor-pointer shadow-inner border border-(--text)/10">
              <input 
                type="color" 
                v-model="newRole.color" 
                class="absolute -top-2 -left-2 w-16 h-16 cursor-pointer"
              />
            </div>
            <input 
              v-model="newRole.color" 
              type="text" 
              class="flex-1 bg-(--bg2) border border-(--border-color) rounded-lg px-4 py-2.5 text-sm text-(--text) uppercase font-mono outline-none focus:border-(--primary)"
              placeholder="#3b82f6"
            />
          </div>
          
          <!-- Palettes prédéfinies -->
          <div class="flex items-center gap-2 mt-3">
            <button 
              v-for="color in presetColors" 
              :key="color"
              @click="newRole.color = color"
              class="w-6 h-6 rounded-full border border-black/20 hover:scale-110 transition-transform shadow-inner"
              :style="{ backgroundColor: color }"
              :class="newRole.color?.toLowerCase() === color ? 'ring-2 ring-white ring-offset-2 ring-offset-(--bg)' : ''"
            />
          </div>
        </div>
      </div>

      <template #footer>
        <button @click="showCreateModal = false" class="px-4 py-2 text-sm font-semibold text-(--text2) hover:text-(--text)">
          Annuler
        </button>
        <button 
          @click="createRole"
          :disabled="!newRole.name || isSaving"
          class="primary flex items-center gap-2"
        >
          <div v-if="isSaving" class="w-4 h-4 border-2 border-(--text)/30 border-t-white rounded-full animate-spin" />
          Créer
        </button>
      </template>
    </Popup>

    <ConfirmDelete 
      v-if="roleToDelete"
      :show="showDeleteConfirm"
      item-type="le rôle"
      :item-name="roleToDelete.name"
      :loading="isDeletingRole"
      @cancel="showDeleteConfirm = false; roleToDelete = null"
      @confirm="executeDeleteRole"
    />

  </div>
</template>

<script lang="ts" setup>
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { usePermissions } from '@/composables/usePermissions';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import { PERMISSION_REGISTRY, permissionGroupsFor, type Permission, type PermissionScope, type PermissionValue, type RoleData } from '@/config/permissions.config';
import useWSocket from '@/composables/useWSocket';
import Popup from '@/components/Popup.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';

const toast = useToast();
const orgId = computed(() => openedOrg.value?.id);
const { fetchRoles, invalidateRolesCache, invalidateCache, fetchPermissions } = usePermissions(orgId);

const loading = ref(true);
const isSaving = ref(false);
const roles = ref<RoleData[]>([]);
const selectedRoleId = ref<string | null>(null);

const showDeleteConfirm = ref(false);
const isDeletingRole = ref(false);
const roleToDelete = ref<RoleData | null>(null);

const showCreateModal = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);

watch(showCreateModal, (val) => {
  if (val) {
    nextTick(() => {
      nameInput.value?.focus();
    });
  }
});
const presetColors = ['#94a3b8', '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef', '#f43f5e'];
const newRole = ref({ name: '', color: presetColors[0] });
const searchQuery = ref('');

// Drag and drop state
const draggedRoleIndex = ref<number | null>(null);
const dragOverRoleIndex = ref<number | null>(null);

const handleDragStart = (index: number) => {
  draggedRoleIndex.value = index;
};

const handleDragEnter = (index: number) => {
  if (draggedRoleIndex.value !== null && draggedRoleIndex.value !== index) {
    dragOverRoleIndex.value = index;
  }
};

const handleDrop = async (index: number) => {
  if (draggedRoleIndex.value === null || draggedRoleIndex.value === index) {
    handleDragEnd();
    return;
  }
  
  const draggedIndex = draggedRoleIndex.value;
  const newRoles = [...roles.value];
  const [removed] = newRoles.splice(draggedIndex, 1);
  if (!removed) return;
  newRoles.splice(index, 0, removed);
  roles.value = newRoles;

  handleDragEnd();

  try {
    await sfetch(`/api/orgs/${orgId.value}/roles/reorder`, {
      method: 'PUT',
      body: JSON.stringify({
        roleIds: roles.value.map(r => r.id)
      })
    });
    toast.show('Hiérarchie mise à jour', 'success');
  } catch (err) {
    console.error(err);
    toast.show("Erreur lors de la sauvegarde de l'ordre", 'error');
    await fetchRoles();
  }
};

const handleDragEnd = () => {
  draggedRoleIndex.value = null;
  dragOverRoleIndex.value = null;
};

// État local des permissions par défaut
const localPerms = ref<Record<string, Record<string, PermissionValue>>>({});
const originalPerms = ref<Record<string, Record<string, PermissionValue>>>({});

// Deux niveaux, deux onglets : l'organisation, et les valeurs par défaut des spaces.
const SCOPE_TABS: Array<{ id: PermissionScope; label: string; icon: string }> = [
  { id: 'org', label: 'Organisation', icon: 'bi bi-building' },
  { id: 'space', label: 'Dans les spaces', icon: 'bi bi-grid' },
];
const scopeTab = ref<PermissionScope>('org');
const groupsByScope = { org: permissionGroupsFor('org'), space: permissionGroupsFor('space') };

let socketRef: any = null;

onMounted(async () => {
  await loadData();
  
  // Setup WebSocket listening
  const socketRefObj = await useWSocket();
  if (socketRefObj.value) {
    socketRef = socketRefObj.value;
    socketRef.on('roles:updated', handleRolesUpdated);
  }
});

onUnmounted(() => {
  if (socketRef) {
    socketRef.off('roles:updated', handleRolesUpdated);
  }
});

const handleRolesUpdated = async () => {
  invalidateCache();
  invalidateRolesCache();
  await fetchPermissions();
  // Ne pas écraser les modifications locales en cours si possible,
  // mais pour faire simple et sûr : on recharge tout discrètement.
  if (!hasChanges.value) {
    loadData(true);
  }
};

async function loadData(silent = false) {
  if (!orgId.value) return;
  if (!silent) loading.value = true;
  
  try {
    invalidateRolesCache();
    const data = await fetchRoles();
    roles.value = data;
    
    // Initialiser l'état local
    const perms: Record<string, Record<string, PermissionValue>> = {};
    for (const role of data) {
      perms[role.id] = {};
      // Initialize all to DENY first
      for (const k of Object.keys(PERMISSION_REGISTRY)) {
        perms[role.id]![k] = 'DENY';
      }
      // Apply actual values
      for (const p of role.permissions) {
        perms[role.id]![p.permission] = p.value;
      }
    }
    
    // Si on a des changements locaux, on ne les écrase pas lors d'un push websocket
    // sauf si c'est le chargement initial
    if (!silent || !hasChanges.value) {
      localPerms.value = JSON.parse(JSON.stringify(perms));
      originalPerms.value = JSON.parse(JSON.stringify(perms));
    } else {
      // Mettre à jour seulement l'original pour le diff futur
      originalPerms.value = JSON.parse(JSON.stringify(perms));
    }
    
    if (roles.value.length > 0 && !selectedRoleId.value) {
      selectedRoleId.value = roles.value[0]?.id || null;
    }

  } catch (err) {
    console.error(err);
    if (!silent) toast.show('Erreur de chargement', 'error');
  } finally {
    loading.value = false;
  }
}

const selectedRole = computed(() => roles.value.find((r: RoleData) => r.id === selectedRoleId.value));

function selectRole(role: RoleData) {
  if (hasChanges.value) {
    toast.show('Veuillez enregistrer ou annuler vos modifications avant de changer de rôle.', 'error');
    return;
  }
  selectedRoleId.value = role.id;
  searchQuery.value = ''; // Reset search on role change
}

const filteredPermissionGroups = computed(() => {
  if (!searchQuery.value) return groupsByScope[scopeTab.value];

  // La recherche couvre les deux niveaux : on ne sait pas toujours où se range une permission.
  const query = searchQuery.value.toLowerCase();
  const prefix = (scope: PermissionScope, name: string) => scope === 'space' ? `Spaces · ${name}` : name;

  return (['org', 'space'] as const).flatMap(scope => groupsByScope[scope].map(group => ({
    ...group,
    name: prefix(scope, group.name),
    keys: group.keys.filter(key => {
      const meta = PERMISSION_REGISTRY[key];
      return meta.label.toLowerCase().includes(query) || meta.description.toLowerCase().includes(query);
    }),
  })));
});

const hasChanges = computed(() => {
  return JSON.stringify(localPerms.value) !== JSON.stringify(originalPerms.value);
});

function resetChanges() {
  localPerms.value = JSON.parse(JSON.stringify(originalPerms.value));
}

// Empêcher la modification de OWNER
function isRoleLocked(role: RoleData): boolean {
  return role.name === 'OWNER'; 
}

function getPermissionValue(roleId: string, perm: Permission): PermissionValue {
  const role = roles.value.find((r: RoleData) => r.id === roleId);
  if (role && role.name === 'OWNER') return 'ALLOW';
  return localPerms.value[roleId]?.[perm] || 'DENY';
}

function togglePermission(roleId: string, perm: Permission) {
  if (!localPerms.value[roleId]) return;
  const current = localPerms.value[roleId][perm];
  localPerms.value[roleId][perm] = current === 'ALLOW' ? 'DENY' : 'ALLOW';
}

async function saveDefaults() {
  if (!orgId.value) return;
  isSaving.value = true;
  try {
    for (const role of roles.value) {
      const current = localPerms.value[role.id];
      const original = originalPerms.value[role.id];
      if (!current || !original) continue;

      const diff: Record<string, PermissionValue> = {};
      let changed = false;
      for (const [k, v] of Object.entries(current)) {
        if (v !== original[k]) {
          diff[k] = v as PermissionValue;
          changed = true;
        }
      }

      if (changed) {
        await sfetch(`/api/orgs/${orgId.value}/roles/${role.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ permissions: diff }),
        });
      }
    }
    
    toast.show('Modifications enregistrées', 'success');
    await loadData(true);
    
    // Invalidate local cache explicitly just in case WebSocket is slow
    invalidateCache();
    await fetchPermissions();

  } catch (err) {
    toast.show('Erreur lors de la sauvegarde', 'error');
  } finally {
    isSaving.value = false;
  }
}

async function createRole() {
  if (!orgId.value || !newRole.value.name) return;
  isSaving.value = true;
  const roleName = newRole.value.name; // Sauvegarder le nom car on va réinitialiser
  
  try {
    const res = await sfetch(`/api/orgs/${orgId.value}/roles`, {
      method: 'POST',
      body: JSON.stringify({
        name: roleName,
        color: newRole.value.color || undefined,
      }),
    });
    
    if (!res.ok) throw new Error();
    
    const createdRoleData = await res.json(); // Le backend retourne le rôle créé
    
    toast.show('Rôle créé', 'success');
    showCreateModal.value = false;
    newRole.value = { name: '', color: presetColors[0] };
    
    // Assigner l'ID directement pour que l'UI soit instantanée
    selectedRoleId.value = createdRoleData.id;
    
    // Recharger la liste
    await loadData(true);

  } catch (err) {
    toast.show('Erreur de création', 'error');
  } finally {
    isSaving.value = false;
  }
}

function deleteRole(role: RoleData) {
  if (!orgId.value) return;
  roleToDelete.value = role;
  showDeleteConfirm.value = true;
}

async function executeDeleteRole() {
  if (!roleToDelete.value || !orgId.value) return;
  isDeletingRole.value = true;
  try {
    const res = await sfetch(`/api/orgs/${orgId.value}/roles/${roleToDelete.value.id}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error();
    toast.show('Rôle supprimé', 'success');
    
    if (selectedRoleId.value === roleToDelete.value.id) {
      selectedRoleId.value = null;
    }
    
    // Le websocket s'occupera de recharger la liste,
    // mais on force localement pour l'UI instantanée
    await loadData(true);
    showDeleteConfirm.value = false;
    roleToDelete.value = null;
  } catch (err) {
    toast.show('Erreur de suppression', 'error');
  } finally {
    isDeletingRole.value = false;
  }
}

onBeforeRouteLeave((_to, _from, next) => {
  if (hasChanges.value) {
    toast.show('Veuillez enregistrer ou annuler vos modifications avant de quitter.', 'error');
    next(false);
  } else {
    next();
  }
});

</script>
