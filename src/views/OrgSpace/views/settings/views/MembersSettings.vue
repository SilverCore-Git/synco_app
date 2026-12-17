<template>
    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            
            <div class="max-w-5xl mx-auto space-y-12">
                
                <div class="mb-8">
                    <h3 class="text-2xl font-black text-(--text) mb-2">{{ part === 'invitations' ? 'Invitations' : 'Membres' }}</h3>
                    <p class="text-sm text-(--text2)">{{ part === 'invitations'
                        ? 'Les liens d\'invitation et les invitations envoyées par e-mail.'
                        : 'Les membres de votre organisation, leur rôle et la place qu\'il reste.' }}</p>
                </div>

                <section class="flex flex-col gap-8">

                    <!-- Carte capacité -->
                    <div data-setting="members-capacity" class="w-full grid gap-4" :class="showSeatsGauge ? 'lg:grid-cols-2' : ''">
                        <CapacityGauge 
                            :used="openedOrg?.members?.length || 0"
                            :max="openedOrg?.maxUsers || 100"
                            unit="Membres"
                            icon="bi-person-badge"
                            title="Capacité du serveur"
                        />
                        <!-- Places prises : membres + invitations en attente (visible seulement de qui gère les membres) -->
                        <CapacityGauge
                            v-if="showSeatsGauge"
                            :used="usedSeats"
                            :max="memberLimit"
                            unit="places"
                            icon="bi-people-fill"
                            title="Limite de l'organisation"
                        />
                    </div>

                    <div
                        v-if="showSeatsGauge && orgFull"
                        class="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-(--text)"
                        role="status"
                    >
                        <i class="bi bi-exclamation-octagon-fill text-red-500 text-lg" />
                        <p>{{ memberLimitMessage(memberLimit) }}</p>
                    </div>

                </section>

                <!-------------------->
                <!-- SECTION MEMBRE -->
                <!-------------------->
                <section v-if="part === 'members'" data-setting="members-list" class="bg-(--bg2) rounded-2xl border border-(--border-color) shadow-sm overflow-hidden flex flex-col">

                    <!-- En-tête avec titre et recherche -->
                    <div class="p-6 border-b border-(--border-color) flex flex-col gap-6 bg-(--bg3)/20">
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <h3 class="text-lg font-bold text-(--text) flex items-center gap-3">
                                Membres
                                <span class="bg-(--primary)/10 text-(--primary) py-1 px-2.5 rounded-lg text-xs">
                                    {{ searchQuery.trim() ? `${filteredMembers.length} / ` : '' }}{{ openedOrg?.members?.length || 0 }}
                                </span>
                            </h3>

                            <!-- Barre de recherche -->
                            <div class="relative w-full sm:w-80 group">
                                <i class="bi bi-search absolute left-4 top-1/2 -translate-y-1/2 text-(--text2) group-focus-within:text-(--primary) transition-colors" />
                                <input
                                    v-model="searchQuery"
                                    type="text"
                                    placeholder="Rechercher un nom ou un email..."
                                    class="w-full bg-(--bg) border border-(--border-color) rounded-xl pl-11 pr-4 py-2.5 text-sm text-(--text) focus:outline-none focus:border-(--primary) focus:ring-1 focus:ring-(--primary) transition-all shadow-inner placeholder:text-(--text2)"
                                />
                            </div>
                        </div>
                    </div>

                    <!-- Contenu principal -->
                    <div class="overflow-x-auto">
                        <div class="w-full">
                            <!-- En-tête (desktop uniquement) -->
                            <div class="sm:grid-cols-[2fr_1fr_1fr_1fr] text-[10px] uppercase tracking-widest text-(--text) bg-(--bg3)/30 border-b border-(--border-color) hidden sm:grid">
                                <div class="px-6 py-4 font-bold">Utilisateur</div>
                                <div class="px-6 py-4 font-bold">Rôle</div>
                                <div class="px-6 py-4 font-bold">Date d'arrivée</div>
                                <div class="px-6 py-4 font-bold text-right">Actions</div>
                            </div>

                            <!-- Liste des membres -->
                            <div class="divide-y divide-(--border-color)">
                                <div
                                    v-for="member in visibleMembers"
                                    :key="member.id"
                                    class="group block sm:grid sm:grid-cols-[2fr_1fr_1fr_1fr] hover:bg-(--bg)/40 transition-colors"
                                >
                                    <!-- Utilisateur (Desktop) -->
                                    <div class="px-6 py-4 flex items-center gap-4 hidden sm:flex">
                                        <div class="relative">
                                            <img
                                                :src="member.user?.avatarUrl || defaultAvatar($p(member.user?.name))"
                                                class="w-10 h-10 rounded-full object-cover bg-(--bg) border border-(--border-color)"
                                            />
                                            <div v-if="isSelf(member.user?.id!)" class="absolute -bottom-1 -right-1 bg-(--primary) w-3.5 h-3.5 rounded-full border-2 border-(--bg2)" title="Vous" />
                                        </div>
                                        <div class="flex flex-col">
                                            <span class="text-sm font-bold text-(--text) group-hover:text-(--primary) transition-colors">
                                                {{ $p(member.user?.name) || 'Utilisateur inconnu' }}
                                            </span>
                                            <span class="text-[11px] text-(--text2)">{{ member.user?.email }}</span>
                                        </div>
                                    </div>

                                    <div class="px-6 py-4 flex items-center hidden sm:flex relative role-dropdown-container" @click.stop>
                                        <button 
                                            @click="toggleRoleDropdown(member.id)"
                                            class="bg-(--bg) border border-(--border-color) rounded-lg px-3 py-1.5 text-xs text-(--text) focus:outline-none focus:border-(--primary) transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50 min-w-[120px] justify-between"
                                            :disabled="isSelf(member.user?.id!) || !can('ORG_MEMBERS')"
                                            :class="{ 'opacity-40 cursor-not-allowed': member?.role === 'OWNER' && isSelf(member.user?.id!) }"
                                        >
                                            <span class="truncate max-w-[150px]">{{ getMemberRoleNames(member) }}</span>
                                            <i class="bi bi-chevron-down text-[10px]" />
                                        </button>
                                        
                                        <!-- Dropdown des rôles -->
                                        <div v-if="openRoleDropdownId === member.id" class="absolute top-12 left-6 z-50 bg-(--bg) border border-(--border-color) shadow-xl rounded-xl p-2 flex flex-col gap-1 min-w-[200px] max-h-64 overflow-y-auto">
                                            <label 
                                                v-for="role in rolesList" 
                                                :key="role.id" 
                                                class="flex items-center gap-3 px-3 py-2 hover:bg-(--bg2) rounded-lg cursor-pointer transition-colors"
                                            >
                                                <input 
                                                    type="checkbox" 
                                                    :value="role.id" 
                                                    :checked="getMemberRoleIds(member).includes(role.id)"
                                                    @change="toggleRoleForMember(member.id, role.id, $event)"
                                                    class="w-4 h-4 rounded border-(--border-color) text-(--primary) focus:ring-(--primary) cursor-pointer"
                                                />
                                                <div class="flex items-center gap-2">
                                                    <div class="w-3 h-3 rounded-full shadow-inner shrink-0" :style="{ backgroundColor: role.color || '#6b7280' }" />
                                                    <span class="text-xs font-semibold text-(--text)">{{ role.name }}</span>
                                                    <span v-if="role.name === 'OWNER'" class="text-[9px] font-black bg-(--text)/5 px-1.5 py-0.5 rounded text-(--text2) uppercase tracking-wider border border-(--border-color) ml-1 shrink-0">Sys</span>
                                                </div>
                                            </label>
                                        </div>
                                    </div>

                                    <!-- Date d'arrivée (Desktop) -->
                                    <div class="px-6 py-4 text-xs text-(--text2) flex items-center hidden sm:flex">
                                        {{ new Date(member.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) }}
                                    </div>

                                    <!-- Actions (Desktop) -->
                                    <div class="px-6 py-4 flex items-center justify-end gap-2 hidden sm:flex">
                                        <button
                                            v-if="!isSelf(member.user?.id!) && can('ORG_MEMBERS')"
                                            @click="confirmKickMember(member.id, $p(member.user?.name) || 'ce membre')"
                                            class="p-2 rounded-xl text-(--text2) hover:bg-red-500/10 hover:text-red-500 transition-colors"
                                            title="Exclure le membre"
                                        >
                                            <i class="bi bi-person-x text-lg" />
                                        </button>
                                        <span v-else class="text-[10px] text-(--text2) uppercase tracking-widest px-2">-</span>
                                    </div>

                                    <!-- Version Mobile -->
                                    <div class="p-6 sm:hidden gap-4">
                                        <div class="flex justify-between items-start">
                                            <!-- Utilisateur (Mobile) -->
                                            <div class="flex items-center gap-3">
                                                <div class="relative">
                                                    <img
                                                        :src="member.user?.avatarUrl || defaultAvatar($p(member.user?.name))"
                                                        class="w-10 h-10 rounded-full object-cover bg-(--bg) border border-(--border-color)"
                                                    />
                                                    <div v-if="isSelf(member.user?.id!)" class="absolute -bottom-1 -right-1 bg-(--primary) w-3.5 h-3.5 rounded-full border-2 border-(--bg2)" title="Vous" />
                                                </div>
                                                <div class="flex flex-col">
                                                    <span class="text-sm font-bold text-(--text)">
                                                        {{ $p(member.user?.name) || 'Utilisateur inconnu' }}
                                                    </span>
                                                    <span class="text-[11px] text-(--text2)">{{ member.user?.email }}</span>
                                                </div>
                                            </div>

                                            <!-- Actions (Mobile) -->
                                            <button
                                                v-if="!isSelf(member.user?.id!) && can('ORG_MEMBERS')"
                                                @click="confirmKickMember(member.id, $p(member.user?.name) || 'ce membre')"
                                                class="p-2 rounded-xl text-red-500 transition-colors"
                                                title="Exclure le membre"
                                            >
                                                <i class="bi bi-person-x text-lg" />
                                            </button>
                                        </div>


                                        <div class="flex flex-col gap-3 pt-3">

                                            <!-- Date d'arrivée -->
                                            <div class="flex gap-1 items-center">
                                                <h3 class="text-[11px] text-(--text) uppercase tracking-widest ">Date d'arrivée :</h3>
                                                <span class="text-xs text-(--text2)">
                                                    {{ new Date(member.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) }}
                                                </span>
                                            </div>

                                            <!-- Rôle (Mobile) -->
                                            <div class="flex flex-col gap-2 relative role-dropdown-container" @click.stop>
                                                <button 
                                                    @click="toggleRoleDropdown(member.id + '-mobile')"
                                                    class="bg-(--bg) border border-(--border-color) rounded-2xl px-4 py-4 text-xs text-(--text) focus:outline-none transition-all cursor-pointer flex items-center justify-between disabled:opacity-50"
                                                    :disabled="isSelf(member.user?.id!) || !can('ORG_MEMBERS')"
                                                    :class="{ 'opacity-40 cursor-not-allowed': member?.role === 'OWNER' && isSelf(member.user?.id!) }"
                                                >
                                                    <span class="truncate">{{ getMemberRoleNames(member) }}</span>
                                                    <i class="bi bi-chevron-down text-sm text-(--text2)" />
                                                </button>
                                                
                                                <div v-if="openRoleDropdownId === (member.id + '-mobile')" class="absolute top-14 left-0 right-0 z-50 bg-(--bg) border border-(--border-color) shadow-2xl rounded-xl p-2 flex flex-col gap-1 max-h-60 overflow-y-auto">
                                                    <label 
                                                        v-for="role in rolesList" 
                                                        :key="role.id" 
                                                        class="flex items-center gap-3 px-3 py-3 hover:bg-(--bg2) rounded-lg cursor-pointer transition-colors"
                                                    >
                                                        <input 
                                                            type="checkbox" 
                                                            :value="role.id" 
                                                            :checked="getMemberRoleIds(member).includes(role.id)"
                                                            @change="toggleRoleForMember(member.id, role.id, $event)"
                                                            class="w-5 h-5 rounded border-(--border-color) text-(--primary) focus:ring-(--primary) cursor-pointer"
                                                        />
                                                        <div class="flex items-center gap-3">
                                                            <div class="w-4 h-4 rounded-full shadow-inner shrink-0" :style="{ backgroundColor: role.color || '#6b7280' }" />
                                                            <span class="text-sm font-semibold text-(--text)">{{ role.name }}</span>
                                                            <span v-if="role.name === 'OWNER'" class="text-[9px] font-black bg-(--text)/5 px-2 py-0.5 rounded text-(--text2) uppercase tracking-wider border border-(--border-color) ml-1 shrink-0">Sys</span>
                                                        </div>
                                                    </label>
                                                </div>
                                            </div>


                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- Pagination : à 1 000 membres on n'affiche qu'une page à la fois -->
                            <div v-if="hiddenMembersCount > 0" class="p-4 flex justify-center border-t border-(--border-color)">
                                <button
                                    @click="visibleCount += MEMBERS_PAGE_SIZE"
                                    class="bg-(--bg) border border-(--border-color) text-(--text2) hover:text-(--text) hover:bg-(--text)/5 rounded-xl px-4 py-2 text-sm font-medium transition-all flex items-center gap-2 cursor-pointer"
                                >
                                    <i class="bi bi-chevron-double-down" />
                                    Afficher {{ Math.min(MEMBERS_PAGE_SIZE, hiddenMembersCount) }} de plus ({{ hiddenMembersCount }} restants)
                                </button>
                            </div>

                            <!-- Message si aucun membre -->
                            <div v-if="filteredMembers.length === 0" class="p-8 text-center text-(--text2) text-sm">
                                Aucun membre ne correspond à votre recherche.
                            </div>
                        </div>
                    </div>
                </section>

                <!----------------------->
                <!-- SECTION INVITAION -->
                <!----------------------->
                <section v-if="part === 'invitations'" data-setting="members-invite-links" class="bg-(--bg2) rounded-2xl border border-(--border-color) shadow-sm overflow-hidden flex flex-col">

                    <div class="p-6 border-b border-(--border-color) flex flex-col gap-6 bg-(--bg3)/20">
                        <div class="flex justify-between items-center">
                            <h3 class="text-lg font-bold text-(--text) flex items-center gap-3">
                                Liens d'invitation
                                <span class="bg-(--text)/10 text-(--text) py-1 px-2.5 rounded-lg text-xs" v-if="inviteLinks.length > 0">
                                    {{ inviteLinks.length }} actifs
                                </span>
                            </h3>
                        </div>

                        <!--  Zone de création de lien d'invitation -->
                        <div class="relative flex flex-col gap-3 w-full">
                            <div 
                                class="flex  flex-col sm:flex-row min-w-0 gap-4 justify-between h-fit
                                ">

                                <div class="relative w-full" v-if="inviteLink.length === 0">
                                    <div 
                                        class=" bg-(--bg) border border-(--border-color) rounded-xl text-sm text-(--text) focus:outline-none focus:border-(--primary) transition-all
                                                flex w-full items-center justify-between
                                                gap-4 p-3
                                        "
                                        title="(0 = infini)"
                                        >
                                        <div class="flex gap-2 min-w-0">
                                            <i class="bi bi-people"></i>
                                            <h3 class="whitespace-nowrap">Nombre d'utilisations</h3>
                                        </div>
                                        
                                        <input
                                            v-model.number="inviteMaxUses"
                                            type="number"
                                            min="0"
                                            class=" appearance-none border-none outline-none p-0 m-0 w-[2.5em]"
                                            title="(0 = infini)"
                                        />
                                    </div>

                                </div>

                                <div class="flex gap-4 sm:gap-3 min-w-0 sm:pr-6">
                                    <button
                                        v-if="inviteLink.length > 0"
                                        @click="copyInvite()"
                                        class="bg-(--bg) border border-(--border-color) text-(--text2) hover:text-(--text) hover:bg-(--text)/5 rounded-xl text-sm font-medium transition-all flex items-center shadow-sm gap-2 cursor-pointer
                                                w-full pl-4 py-3 overflow-hidden pr-7"
                                    >
                                        <i class="bi bi-link rotate-135"/>
                                        <div class=" max-w-fit min-w-full text-ellipsis whitespace-nowrap overflow-hidden text-center">
                                            {{inviteLink}}
                                        </div>
                                    </button>

                                    <button 
                                        @click="inviteLink.length === 0 ? createInviteLink() : copyInvite()" 
                                        :disabled="inviteLink.length === 0 && orgFull"
                                        :title="inviteLink.length === 0 && orgFull ? memberLimitMessage(memberLimit) : undefined"
                                        class="primary flex items-center justify-center gap-2 whitespace-nowrap shadow-sm !w-full sm:!w-auto disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        <i class="bi" :class="inviteLink.length === 0 ? 'bi-stars' : copied ? 'bi-check-lg' : 'bi-copy'" />
                                        {{ inviteLink.length === 0 ? 'Générer' : copied ? 'Copié' : 'Copier' }}
                                    </button>
                                </div>
                                
                                <button 
                                    v-if="inviteLink.length > 0"
                                    @click="inviteLink = ''"
                                    class="bg-(--bg) border border-(--border-color) text-(--text2) hover:text-(--text) hover:bg-(--text)/5 rounded-xl px-3 py-3 text-sm font-medium transition-all flex items-center justify-center shadow-sm gap-2 cursor-pointer
                                            "
                                    title="Nouveau lien"
                                >
                                    <i class="bi bi-plus-lg" />
                                    <h3 class="whitespace-nowrap">Nouveau lien</h3>
                                    
                                </button>
                               

                            </div>
                        </div>

                    </div>

                    <div v-if="genericInviteLinks.length > 0" class="overflow-x-auto">
                        <div class="w-full">

                            <!-- Header -->
                            <div class="sm:grid-cols-[1fr_1fr_1fr_1fr] text-[10px] uppercase tracking-widest text-(--text) bg-(--bg3)/30 border-b border-(--border-color)
                                        hidden sm:grid
                            ">
                                <div class="px-6 py-4 font-bold">Code</div>
                                <div
                                    class="px-6 py-4 font-bold
                                            hidden sm:block
                                ">Utilisations</div>
                                <div
                                    class="px-6 py-4 font-bold
                                            hidden sm:block
                                ">Expiration</div>
                                <div class="px-6 py-4 font-bold text-right">Actions</div>
                            </div>

                            <!-- Body -->
                            <div class="divide-y divide-(--border-color)">
                                <div
                                    v-for="link in genericInviteLinks"
                                    :key="link.id"
                                    class="group block sm:grid sm:grid-cols-[1fr_1fr_1fr_1fr] hover:bg-(--bg)/40 transition-colors"
                                >
                                    <!-- Code -->
                                    <div 
                                        class="px-6 py-4 flex items-center
                                                hidden sm:flex
                                    ">
                                        <span class="text-sm font-mono text-(--text) bg-(--bg) px-3 py-1.5 rounded-lg border border-(--border-color)">
                                            {{ link.code.substring(0, 8) }}...
                                        </span>
                                    </div>

                                    <!-- Utilisations -->
                                    <div 
                                        class="px-6 py-4 text-sm flex items-center
                                        hidden sm:flex
                                    ">
                                        <span :class="link.maxUses && link.uses >= link.maxUses ? 'text-red-400 font-bold' : 'text-(--text)'" class="pr-1.5 ">
                                            {{ link.uses }}
                                        </span>
                                        <span class="text-(--text2) whitespace-nowrap"> / {{ link.maxUses || '∞' }}</span>
                                    </div>

                                    <!-- Expiration -->
                                    <div 
                                        class="px-6 py-4 text-xs text-(--text2) flex items-center
                                        hidden sm:flex
                                    ">
                                        {{ link.expiresAt ? new Date(link.expiresAt).toLocaleDateString('fr-FR') : 'Jamais' }}
                                    </div>



                                    <!-- Actions -->
                                    <div 
                                        class="px-6 py-4 flex items-center justify-end gap-2 
                                        hidden sm:flex
                                    ">
                                        <button
                                            @click="copyInviteLink(link.code)"
                                            class="p-2 rounded-xl text-(--primary) transition-colors"
                                            title="Copier le lien complet"
                                        >
                                            <i class="bi bi-clipboard " />
                                        </button>
                                        <button
                                            @click="deleteInvite(link.code, 1)"
                                            class="p-2 rounded-xl text-(--text2) hover:text-red-500 hover:bg-red-500/10 transition-colors"
                                            title="Révoquer le lien"
                                        >
                                            <i class="bi bi-trash" />
                                        </button>
                                    </div>

                                    <!-- mobile -->
                                    <div
                                        class="p-6 sm:hidden gap-1"
                                    >
                                        <div
                                            class="flex justify-between"
                                        >   
                                            <!-- Code -->
                                            <div 
                                                class="flex items-center"
                                            >
                                                <h3
                                                    class="pr-2"
                                                >Code :</h3>
                                                
                                                <span class="text-sm font-mono text-(--text) bg-(--bg) rounded-lg border border-(--border-color) h-fit w-fit px-2 py-0.5">
                                                    {{ link.code.substring(0, 8) }}...
                                                </span>
                                            </div>
                                            
                                            <!-- Supprimer -->
                                            <button
                                                @click="deleteInvite(link.code, 1)"
                                                class="p-2 rounded-xl text-red-500 transition-colors"
                                                title="Révoquer le lien"
                                            >
                                                <i class="bi bi-trash" />
                                            </button>
                                        </div>


                                        <div
                                            class="flex justify-between items-baseline py-4"
                                        >   
                                            <!-- Utilisation -->
                                            <div 
                                                class="flex items-center "
                                            >
                                                <h3
                                                    class="pr-2"
                                                >Utilisations : </h3>

                                                <span :class="link.maxUses && link.uses >= link.maxUses ? 'text-red-400 font-bold' : 'text-(--text)'" class="text-(--text2) pr-1">
                                                    {{ link.uses }}
                                                </span>
                                                <span class="text-(--text2) whitespace-nowrap"> / {{ link.maxUses || '∞' }}</span>
                                            </div>

                                            <!-- Expiration -->
                                            <div 
                                                class="flex flex-col gap-1 "
                                            >
                                                <h3>Expiration :</h3>

                                                <h3
                                                    class="text-(--text2)"
                                                >
                                                    {{ link.expiresAt ? new Date(link.expiresAt).toLocaleDateString('fr-FR') : 'Jamais' }}
                                                </h3>
                                            </div> 
                                        </div>


                                        <button
                                            @click="copyInviteLink(link.code)"
                                            class="bg-(--bg) rounded-lg border border-(--border-color) text-(--text) rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-2 whitespace-nowrap shadow-sm cursor-pointer
                                                px-6 py-3 w-full "


                                            title="Copier le lien complet"
                                        >
                                            <i class="bi bi-copy" />
                                            <h3>Copier URL</h3>
                                        </button>

                                    </div>



                                </div>
                            </div>

                        </div>
                    </div>



                    <div v-else class="p-8 text-center text-(--text2) text-sm">
                        Aucun lien d'invitation actif.
                    </div>

                </section>

                <!----------------------------->
                <!-- SECTION INVITATION EMAIL -->
                <!----------------------------->
                <section v-if="part === 'invitations'" data-setting="members-email-invites" class="bg-(--bg2) rounded-2xl border border-(--border-color) shadow-sm overflow-hidden flex flex-col">

                    <div class="p-6 border-b border-(--border-color) flex flex-col gap-6 bg-(--bg3)/20">
                        <div class="flex justify-between items-center">
                            <h3 class="text-lg font-bold text-(--text) flex items-center gap-3">
                                Invitations par e-mail
                                <span class="bg-(--text)/10 text-(--text) py-1 px-2.5 rounded-lg text-xs" v-if="emailInvites.length > 0">
                                    {{ emailInvites.length }} en attente
                                </span>
                            </h3>
                        </div>

                        <p v-if="orgFull" class="flex items-start gap-2 text-xs text-red-400">
                            <i class="bi bi-exclamation-octagon-fill" />
                            <span>{{ memberLimitMessage(memberLimit) }}</span>
                        </p>

                        <!-- Zone de saisie de l'adresse à inviter -->
                        <div class="flex flex-col sm:flex-row gap-3" v-if="can('ORG_MEMBERS')">
                            <input
                                v-model="inviteEmail"
                                type="email"
                                placeholder="adresse@email.com"
                                class="flex-1 bg-(--bg) border border-(--border-color) rounded-xl px-4 py-3 text-sm text-(--text) focus:outline-none focus:border-(--primary) focus:ring-1 focus:ring-(--primary) transition-all shadow-inner placeholder:text-(--text2)"
                                @keyup.enter="sendEmailInvite()"
                            />
                            <button
                                @click="sendEmailInvite()"
                                :disabled="sendingEmailInvite || !inviteEmail.trim() || orgFull"
                                :title="orgFull ? memberLimitMessage(memberLimit) : undefined"
                                class="primary flex items-center justify-center gap-2 whitespace-nowrap shadow-sm !w-full sm:!w-auto disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <i class="bi" :class="sendingEmailInvite ? 'bi-arrow-repeat animate-spin' : 'bi-envelope-plus'" />
                                Envoyer l'invitation
                            </button>
                        </div>
                    </div>

                    <div v-if="emailInvites.length > 0" class="divide-y divide-(--border-color)">
                        <div
                            v-for="inv in emailInvites"
                            :key="inv.id"
                            class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-6 hover:bg-(--bg)/40 transition-colors"
                        >
                            <div class="flex items-center gap-3 min-w-0">
                                <i class="bi bi-envelope text-(--text2)" />
                                <div class="flex flex-col min-w-0">
                                    <span class="text-sm font-semibold text-(--text) truncate">{{ inv.email }}</span>
                                    <span class="text-[11px]" :class="isExpired(inv) ? 'text-red-400' : 'text-(--text2)'">
                                        {{ isExpired(inv) ? 'Expirée' : `Expire le ${new Date(inv.expiresAt).toLocaleDateString('fr-FR')}` }}
                                    </span>
                                </div>
                            </div>

                            <div class="flex items-center gap-2 shrink-0" v-if="can('ORG_MEMBERS')">
                                <button
                                    @click="sendEmailInvite(inv.email)"
                                    :disabled="sendingEmailInvite"
                                    class="bg-(--bg) border border-(--border-color) text-(--text2) hover:text-(--text) hover:bg-(--text)/5 rounded-xl px-3 py-2 text-xs font-medium transition-all flex items-center gap-2 disabled:opacity-50"
                                    title="Renvoyer l'invitation"
                                >
                                    <i class="bi bi-arrow-repeat" />
                                    Renvoyer
                                </button>
                                <button
                                    @click="deleteInvite(inv.code, 1)"
                                    class="p-2 rounded-xl text-(--text2) hover:text-red-500 hover:bg-red-500/10 transition-colors"
                                    title="Révoquer l'invitation"
                                >
                                    <i class="bi bi-trash" />
                                </button>
                            </div>
                        </div>
                    </div>

                    <div v-else class="p-8 text-center text-(--text2) text-sm">
                        Aucune invitation par e-mail en attente.
                    </div>

                </section>

            </div>

        </main>


    <ConfirmDelete 
        :show="showConfirmDelete !== null"
        item-name="ce lien d'invitation"
        @cancel="showConfirmDelete = null"
        @confirm="deleteInvite(showConfirmDelete!, 2)"
    />

    <ConfirmDelete 
        :show="showConfirmKick !== null"
        :item-name="memberNameToKick"
        @cancel="showConfirmKick = null"
        @confirm="removeMember(showConfirmKick!)"
    />

    <!-- Racine unique (Popup/ConfirmDelete sont téléportés dans body) : les <Transition> de changement de vue n'animent qu'un élément. -->
    </div>
</template>

<script lang="ts" setup>

import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { ref, computed, onMounted, watch } from 'vue';
import { openedOrg, user } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import CapacityGauge from '@/components/common/CapacityGauge.vue';
import { usePermissions } from '@/composables/usePermissions';
import { getMemberLimit, getUsedSeats, isMemberLimitError, memberLimitMessage } from '@/config/orgLimits';
import { startPendingRotations } from '@/services/keyRotationRunner';

/** Page Membres (liste, rôles, capacité) ou page Invitations (liens, e-mails) : deux pages du registre. */
withDefaults(defineProps<{ part?: 'members' | 'invitations' }>(), { part: 'members' });

const toast = useToast();

const searchQuery = ref<string>('');
const copied = ref<boolean>(false);
const inviteLinks = ref<any[]>([]);
const inviteLink = ref<string>('');
const inviteMaxUses = ref<number>(1);
const inviteEmail = ref<string>('');
const sendingEmailInvite = ref<boolean>(false);

// Une même liste (OrgInvite) porte les liens génériques et les invitations
// nominatives par e-mail : on la scinde ici plutôt que côté API pour garder
// un seul fetch et un seul "Révoquer" (deleteInvite, par code) pour les deux.
const genericInviteLinks = computed(() => inviteLinks.value.filter(l => !l.email));
const emailInvites = computed(() => inviteLinks.value.filter(l => !!l.email));

const isExpired = (invite: any) => !!invite.expiresAt && new Date(invite.expiresAt) < new Date();

// Pagination des membres : une page à la fois (l'org peut monter à 1 000 membres).
const MEMBERS_PAGE_SIZE = 50;
const visibleCount = ref<number>(MEMBERS_PAGE_SIZE);
const inviteLinksLoaded = ref<boolean>(false);

const orgId = computed(() => openedOrg.value?.id);
const { fetchRoles, can } = usePermissions(orgId);
const rolesList = ref<any[]>([]);

const getMemberRoleIds = (member: any): string[] => {
    if (member.memberRoles && member.memberRoles.length > 0) {
        return [...member.memberRoles]
            .sort((a: any, b: any) => (b.role?.position ?? 0) - (a.role?.position ?? 0))
            .map((mr: any) => mr.roleId);
    }
    const legacyRole = rolesList.value.find(r => r.name === member.role);
    return legacyRole ? [legacyRole.id] : [];
};

const getMemberRoleNames = (member: any): string => {
    const ids = getMemberRoleIds(member);
    if (ids.length === 0) return 'Aucun rôle';
    const names = ids.map(id => rolesList.value.find(r => r.id === id)?.name).filter(Boolean);
    if (names.length === 0) return 'Inconnu';
    if (names.length === 1) return names[0] as string;
    return `${names[0]} (+${names.length - 1})`;
};

const openRoleDropdownId = ref<string | null>(null);

const toggleRoleDropdown = (memberId: string) => {
    if (openRoleDropdownId.value === memberId) {
        openRoleDropdownId.value = null;
    } else {
        openRoleDropdownId.value = memberId;
    }
};

onMounted(() => {
    document.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (!target.closest('.role-dropdown-container')) {
            openRoleDropdownId.value = null;
        }
    });
});

const toggleRoleForMember = async (memberId: string, roleId: string, event: Event) => {
    const member = openedOrg.value?.members?.find(m => m.id === memberId);
    if (!member) return;
    
    let currentRoleIds = getMemberRoleIds(member);
    const isChecked = (event.target as HTMLInputElement).checked;
    
    if (isChecked) {
        if (!currentRoleIds.includes(roleId)) currentRoleIds.push(roleId);
    } else {
        currentRoleIds = currentRoleIds.filter(id => id !== roleId);
    }
    
    await updateRoles(memberId, currentRoleIds);
};

// Modals state
const showConfirmDelete = ref<string | null>(null);
const showConfirmKick = ref<string | null>(null);
const memberNameToKick = ref<string>('');

const filteredMembers = computed(() => {
    if (!openedOrg.value?.members) return [];
    return openedOrg.value.members.filter(m => {
        const nameMatch = m.user?.name?.toLowerCase().includes(searchQuery.value.toLowerCase());
        const emailMatch = m.user?.email?.toLowerCase().includes(searchQuery.value.toLowerCase());
        return nameMatch || emailMatch;
    });
});

const visibleMembers = computed(() => filteredMembers.value.slice(0, visibleCount.value));
const hiddenMembersCount = computed(() => Math.max(0, filteredMembers.value.length - visibleCount.value));
watch(searchQuery, () => { visibleCount.value = MEMBERS_PAGE_SIZE; });

// Limite de membres (PC30). Le serveur fait foi : config.memberLimit prime sur la constante.
// pendingInviteCount vaut null pour qui ne gère pas les membres : on n'affiche alors aucun compteur.
const memberLimit = computed(() => getMemberLimit(openedOrg.value));
const serverPendingInvites = computed(() => openedOrg.value?.stats?.pendingInviteCount ?? null);
const showSeatsGauge = computed(() => can('ORG_MEMBERS') && serverPendingInvites.value !== null);
// Une fois la liste chargée on la suit en direct (création, révocation) ; sinon valeur serveur.
const pendingSeats = computed(() => inviteLinksLoaded.value
    ? emailInvites.value.filter(i => !isExpired(i)).length
    : (serverPendingInvites.value ?? 0));
const usedSeats = computed(() => getUsedSeats(openedOrg.value?.members?.length ?? openedOrg.value?.stats?.memberCount ?? 0, pendingSeats.value));
const orgFull = computed(() => showSeatsGauge.value && usedSeats.value >= memberLimit.value);

const isSelf = (userId: string) => {
    return user.value?.id === userId;
};

const copyInvite = () => {
    navigator.clipboard.writeText(inviteLink.value);
    copied.value = true;
    setTimeout(() => copied.value = false, 2000);
};

const copyInviteLink = (code: string) => {
    const fullUrl = `${window.location.origin}/invite/${code}`;
    navigator.clipboard.writeText(fullUrl);
    toast.show('Lien copié dans le presse-papier !', 'success');
};

const deleteInvite = async (code: string, state: 1 | 2) => {
    
    if (state === 1) 
    {
        showConfirmDelete.value = code;
    } 
    else if (state === 2) 
    {

        showConfirmDelete.value = null;
        const res = await sfetch(`/api/orgs/users/inviteLink/${code}`, {
            method: 'DELETE'
        });

        if (res.ok) 
        {
            toast.show('Lien révoqué avec succès.', 'success');
            inviteLinks.value = inviteLinks.value.filter(link => link.code !== code);
        } 
        else 
        {
            toast.show('Erreur lors de la révocation du lien.', 'error');
        }

    }

};

const updateRoles = async (memberId: string, roleIds: string[]) => {
    try {
        const res = await sfetch(`/api/orgs/users/${openedOrg.value!.id}/role/${memberId}`, {
            method: 'PATCH',
            body: JSON.stringify({ roleIds })
        });

        if (res.ok) {
            toast.show('Rôles mis à jour', 'success');

            // Refléter le changement localement : le back ne notifie pas
            // ce panel (seul roles:updated est émis, écouté par RolesSettings).
            const member = openedOrg.value?.members?.find(m => m.id === memberId);
            if (member) {
                member.memberRoles = roleIds.map(roleId => ({
                    roleId,
                    role: rolesList.value.find(r => r.id === roleId),
                }));
                member.role = roleIds.some(id => rolesList.value.find(r => r.id === id)?.name === 'OWNER')
                    ? 'OWNER'
                    : 'MEMBER';
            }
        } else {
            const data = await res.json();
            toast.show(data.error || 'Erreur lors de la mise à jour', 'error');
        }
    } catch (err) {
        toast.show('Erreur de connexion', 'error');
    }
};

const confirmKickMember = (memberId: string, memberName: string) => {
    memberNameToKick.value = `le membre ${memberName}`;
    showConfirmKick.value = memberId;
};

const removeMember = async (memberId: string) => {

    showConfirmKick.value = null;
    
    try {

        const res = await sfetch(`/api/orgs/users/${openedOrg.value!.id}/kick/${memberId}`, {
            method: 'POST'
        }).then(res => res.json());

        if (res.error) {
            toast.show(res.error, 'error');
        } else {
            toast.show(res.message, 'success');
            // Rotation des clés (docs/plan/14 §4.1, D1 = C) : l'appareil qui expulse renouvelle, en tâche de fond.
            void startPendingRotations(openedOrg.value!.id);
        }

    } catch (err) {
        toast.show('Erreur lors de l\'exclusion du membre.', 'error');
    }

};

const createInviteLink = async () => {

    try {

        const res = await sfetch('/api/orgs/users/inviteLink/create', {
            method: 'POST',
            body: JSON.stringify({ 
                organizationId: openedOrg.value?.id,
                maxUses: inviteMaxUses.value > 0 ? inviteMaxUses.value : null, 
                expiresInHours: 24
            })
        });
        const invite = await res.json();

        if (isMemberLimitError(invite)) {
            toast.show(memberLimitMessage(invite.limit ?? memberLimit.value), 'error', 6000);
            return;
        }
        if (!res.ok || !invite.code) {
            toast.show(invite.error || 'Erreur lors de la création du lien.', 'error');
            return;
        }

        inviteLink.value = `${window.location.origin}/invite/${invite.code}`;
        
        // Add to the list to show immediately
        inviteLinks.value.unshift(invite);

    } catch (err) {
        toast.show('Erreur lors de la création du lien.', 'error');
    }

};

const sendEmailInvite = async (resendTo?: string) => {

    const email = (resendTo ?? inviteEmail.value).trim();
    if (!email || sendingEmailInvite.value) return;

    sendingEmailInvite.value = true;

    try {

        const res = await sfetch('/api/orgs/users/inviteLink/email', {
            method: 'POST',
            body: JSON.stringify({ organizationId: openedOrg.value?.id, email })
        });
        const data = await res.json();

        // Renvoyée (OK) ou créée mais non délivrée (502) : l'API remplace
        // toute invitation en attente pour cette adresse par une nouvelle,
        // on reflète donc la même substitution côté liste locale.
        if (isMemberLimitError(data)) {
            toast.show(memberLimitMessage(data.limit ?? memberLimit.value), 'error', 6000);
            return;
        }

        const invite = res.ok ? data : data.invite;

        if (invite) {
            inviteLinks.value = inviteLinks.value.filter(l => l.email?.toLowerCase() !== email.toLowerCase());
            inviteLinks.value.unshift(invite);
        }

        if (res.ok) {
            toast.show(`Invitation envoyée à ${email}.`, 'success');
            if (!resendTo) inviteEmail.value = '';
        } else {
            toast.show(data.error || "Erreur lors de l'envoi de l'invitation.", 'error');
        }

    } catch (err) {
        toast.show('Erreur de connexion', 'error');
    } finally {
        sendingEmailInvite.value = false;
    }

};

onMounted(async () => {
    try {
        const res = await sfetch(`/api/orgs/users/inviteLink/${openedOrg.value?.id}`);
        if (res.ok) {
            inviteLinks.value = await res.json() || [];
            inviteLinksLoaded.value = true;
        }
    } catch (err) {
        console.error("Erreur chargement liens", err);
    }
    
    try {
        rolesList.value = await fetchRoles();
    } catch (err) {
        console.error("Erreur chargement roles", err);
    }
});

</script>