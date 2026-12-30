<template>
  <Window :is-open="isOpen" :hideCloseBtn="true" :z-index="2500" @close="closeViewer">
    <div class="w-full h-full bg-(--bg) overflow-hidden flex flex-col">
      <!-- Header -->
      <div class="px-6 py-4 border-b border-(--bg2)/5 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-3 min-w-0">
                <i :class="[getFileInfo(file).icon, getFileInfo(file).color]" class="text-xl" />
                <h3 class="text-lg font-semibold text-(--text) truncate" :title="file.originalName">
                  {{ $pf(file.originalName) }}
                </h3>
              </div>

              <div class="flex items-center gap-2">
                <button
                  v-if="boardLive"
                  type="button"
                  class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg text-(--primary) transition-colors active:scale-95"
                  :class="boardPanel === 'people' ? 'bg-(--primary)/20' : 'bg-(--primary)/10 hover:bg-(--primary)/20'"
                  :title="`Voir qui est sur le tableau. ${boardIsSaver ? 'Ce poste enregistre le tableau automatiquement.' : 'Le tableau est enregistré automatiquement.'}`"
                  :aria-pressed="boardPanel === 'people'"
                  @click="boardPanel = boardPanel === 'people' ? null : 'people'"
                >
                  <i class="bi bi-broadcast" />
                  En direct · {{ boardPeerCount + 1 }}
                </button>
                <span
                  v-if="isWhiteboard && boardReady && !canEditBoard"
                  class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg bg-(--bg2)/50 text-(--text2)"
                  title="Vous n'avez pas le droit de modifier ce tableau"
                >
                  <i class="bi bi-eye" />
                  Lecture seule
                </span>
                <!-- Enregistrement automatique, comme le PDF : seul l'enregistreur (ou le poste seul) l'affiche. -->
                <span
                  v-else-if="isWhiteboard && boardReady && (boardIsSaver || !boardLive)"
                  class="flex items-center gap-1.5 px-2 py-1.5 mr-1 text-xs text-(--text2)"
                  role="status"
                >
                  <template v-if="isSaving"><i class="bi bi-arrow-repeat animate-spin" />Enregistrement…</template>
                  <template v-else-if="boardSaveFailed"><i class="bi bi-exclamation-triangle" />Non enregistré</template>
                  <template v-else-if="isBoardDirty"><i class="bi bi-pencil" />Modifié</template>
                  <template v-else><i class="bi bi-check2" />Enregistré</template>
                </span>
                <template v-if="isPdf && pdfStatus?.synced">
                  <button
                    v-if="pdfStatus.live"
                    type="button"
                    class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg text-(--primary) transition-colors active:scale-95"
                    :class="pdfPanel === 'people' ? 'bg-(--primary)/20' : 'bg-(--primary)/10 hover:bg-(--primary)/20'"
                    :title="`Voir qui est sur le PDF. ${pdfStatus.isSaver ? 'Ce poste enregistre le PDF automatiquement.' : 'Le PDF est enregistré automatiquement.'}`"
                    :aria-pressed="pdfPanel === 'people'"
                    @click="pdfPanel = pdfPanel === 'people' ? null : 'people'"
                  >
                    <i class="bi bi-broadcast" />
                    En direct · {{ pdfStatus.peerCount + 1 }}
                  </button>
                  <span
                    v-if="!pdfStatus.canWrite"
                    class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg bg-(--bg2)/50 text-(--text2)"
                    title="Vous n'avez pas le droit de modifier ce PDF"
                  >
                    <i class="bi bi-eye" />
                    Lecture seule
                  </span>
                  <span
                    v-else-if="pdfStatus.isSaver || !pdfStatus.live"
                    class="flex items-center gap-1.5 px-2 py-1.5 mr-1 text-xs text-(--text2)"
                    role="status"
                  >
                    <template v-if="pdfStatus.saving"><i class="bi bi-arrow-repeat animate-spin" />Enregistrement…</template>
                    <template v-else-if="pdfStatus.dirty"><i class="bi bi-pencil" />Modifié</template>
                    <template v-else><i class="bi bi-check2" />Enregistré</template>
                  </span>
                </template>
                <template v-if="isMarkdown && docStatus?.synced">
                  <button
                    v-if="docStatus.live"
                    type="button"
                    class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg text-(--primary) transition-colors active:scale-95"
                    :class="docPanel === 'people' ? 'bg-(--primary)/20' : 'bg-(--primary)/10 hover:bg-(--primary)/20'"
                    :title="`Voir qui est sur le document. ${docStatus.isSaver ? 'Ce poste enregistre le document automatiquement.' : 'Le document est enregistré automatiquement.'}`"
                    :aria-pressed="docPanel === 'people'"
                    @click="docPanel = docPanel === 'people' ? null : 'people'"
                  >
                    <i class="bi bi-broadcast" />
                    En direct · {{ docStatus.peerCount + 1 }}
                  </button>
                  <span
                    v-if="!docStatus.canWrite"
                    class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg bg-(--bg2)/50 text-(--text2)"
                    title="Vous n'avez pas le droit de modifier ce document"
                  >
                    <i class="bi bi-eye" />
                    Lecture seule
                  </span>
                  <span
                    v-else-if="docStatus.isSaver || !docStatus.live"
                    class="flex items-center gap-1.5 px-2 py-1.5 mr-1 text-xs text-(--text2)"
                    role="status"
                  >
                    <template v-if="docStatus.saving"><i class="bi bi-arrow-repeat animate-spin" />Enregistrement…</template>
                    <template v-else-if="docStatus.dirty"><i class="bi bi-pencil" />Modifié</template>
                    <template v-else><i class="bi bi-check2" />Enregistré</template>
                  </span>
                </template>
                <template v-if="isOffice && officeStatus?.synced">
                  <span
                    v-if="officeStatus.live"
                    class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg bg-(--primary)/10 text-(--primary)"
                    :title="officeStatus.isSaver ? 'Ce poste enregistre le document automatiquement.' : 'Le document est enregistré automatiquement.'"
                  >
                    <i class="bi bi-broadcast" />
                    En direct · {{ officeStatus.peerCount + 1 }}
                  </span>
                  <span
                    v-if="!officeStatus.canWrite"
                    class="flex items-center gap-1.5 px-3 py-1.5 mr-1 text-xs font-semibold rounded-lg bg-(--bg2)/50 text-(--text2)"
                    title="Vous n'avez pas le droit de modifier ce document"
                  >
                    <i class="bi bi-eye" />
                    Lecture seule
                  </span>
                  <span
                    v-else-if="officeStatus.isSaver || !officeStatus.live"
                    class="flex items-center gap-1.5 px-2 py-1.5 mr-1 text-xs text-(--text2)"
                    role="status"
                  >
                    <template v-if="officeStatus.saving"><i class="bi bi-arrow-repeat animate-spin" />Enregistrement…</template>
                    <template v-else-if="officeStatus.dirty"><i class="bi bi-pencil" />Modifié</template>
                    <template v-else><i class="bi bi-check2" />Enregistré</template>
                  </span>
                  <span
                    class="flex items-center px-2 py-1 mr-1 text-[10px] font-bold uppercase tracking-wider rounded-md bg-(--primary)/10 text-(--primary)"
                    :title="BETA_NOTICE"
                  >Bêta</span>
                </template>
                <!-- CSV, TSV, SQL : tableau (lecture, filtres, requêtes) ou texte (modification). -->
                <div
                  v-if="dataFormat && !isSqliteFile && isTextFile"
                  class="flex items-center rounded-lg border border-(--border-color) p-0.5 text-sm"
                  role="group"
                  aria-label="Affichage du fichier"
                >
                  <button
                    v-for="v in DATA_VIEWS"
                    :key="v.id"
                    type="button"
                    class="flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors"
                    :class="dataView === v.id ? 'bg-(--text)/10 text-(--text)' : 'text-(--text2) hover:text-(--text)'"
                    :aria-pressed="dataView === v.id"
                    @click="dataView = v.id"
                  >
                    <i :class="v.icon" />{{ v.label }}
                  </button>
                </div>
                <!-- JSON : carte mentale (lecture) ou texte (modification). -->
                <div
                  v-if="isJsonMap"
                  class="flex items-center rounded-lg border border-(--border-color) p-0.5 text-sm"
                  role="group"
                  aria-label="Affichage du fichier"
                >
                  <button
                    v-for="v in JSON_VIEWS"
                    :key="v.id"
                    type="button"
                    class="flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors"
                    :class="jsonView === v.id ? 'bg-(--text)/10 text-(--text)' : 'text-(--text2) hover:text-(--text)'"
                    :aria-pressed="jsonView === v.id"
                    @click="jsonView = v.id"
                  >
                    <i :class="v.icon" />{{ v.label }}
                  </button>
                </div>
                <button
                  v-if="isDirty && !isWhiteboard"
                  @click="saveContent"
                  class="primary !px-4 !py-2 text-sm gap-2"
                  :class="{ 'loader': isSaving }"
                  :disabled="isSaving"
                >
                  <i class="bi bi-floppy" />
                  Enregistrer
                </button>
                <button
                  v-if="showParentFolder && file.workspaceId"
                  @click="openParentFolder"
                  class="p-2 rounded-lg hover:bg-(--text)/5 text-(--text2) hover:text-(--text) active:scale-90 transition-all duration-200 ml-2"
                  title="Ouvrir le dossier parent"
                  aria-label="Ouvrir le dossier parent"
                >
                  <i class="bi bi-folder2-open text-lg" />
                </button>
                <!-- Barre latérale du fichier : ses onglets dépendent du type (plan, cadres, annotations, symboles…, présents). -->
                <button
                  v-if="sidePanelAvailable"
                  type="button"
                  class="p-2 ml-2 rounded-lg hover:bg-(--text)/5 text-(--text2) hover:text-(--text) active:scale-90 transition-all duration-200"
                  :class="{ 'bg-(--text)/5 text-(--text)': sidePanelOpen }"
                  :title="sidePanelOpen ? 'Fermer le panneau' : sidePanelTitle"
                  :aria-label="sidePanelOpen ? 'Fermer le panneau latéral' : 'Ouvrir le panneau latéral'"
                  :aria-pressed="sidePanelOpen"
                  @click="toggleSidePanel"
                >
                  <i class="bi bi-layout-sidebar-reverse text-lg" />
                </button>
                <DropDown v-if="isMarkdown && docStatus?.synced" align="right" :z-index="2550" @toggled="onDocMenu">
                  <template #trigger>
                    <button
                      type="button"
                      class="p-2 rounded-lg hover:bg-(--text)/5 text-(--text2) hover:text-(--text) active:scale-90 transition-all duration-200"
                      title="Plus d'options"
                      aria-label="Plus d'options"
                      aria-haspopup="menu"
                    >
                      <i class="bi text-lg" :class="docExporting ? 'bi-arrow-repeat animate-spin inline-block' : 'bi-three-dots'" />
                    </button>
                  </template>
                  <template #content>
                    <template v-if="docStatus?.canWrite">
                      <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2 disabled:opacity-40 disabled:pointer-events-none" :disabled="!docHistory.canUndo" @click="docEditor?.undo()">
                        <i class="bi bi-arrow-counterclockwise" />Annuler<span class="ml-auto pl-4 text-xs text-(--text2)">Ctrl+Z</span>
                      </button>
                      <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2 disabled:opacity-40 disabled:pointer-events-none" :disabled="!docHistory.canRedo" @click="docEditor?.redo()">
                        <i class="bi bi-arrow-clockwise" />Rétablir<span class="ml-auto pl-4 text-xs text-(--text2)">Ctrl+Y</span>
                      </button>
                      <div class="h-px bg-(--border-color) my-1" />
                    </template>
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="docEditor?.openSearch()">
                      <i class="bi bi-search" />Rechercher<span class="ml-auto pl-4 text-xs text-(--text2)">Ctrl+F</span>
                    </button>

                    <p class="px-3 pt-2.5 pb-1 text-[10px] font-bold text-(--text2) uppercase tracking-wider">Affichage</p>
                    <button
                      v-for="mode in DOC_LAYOUTS"
                      :key="mode.a4 ? 'a4' : 'infinite'"
                      type="button"
                      role="menuitemradio"
                      :aria-checked="!!docPageView === mode.a4"
                      class="dropdown-item-annimate dropdown-item-style gap-2"
                      @click="docPageView = mode.a4"
                    >
                      <i class="bi" :class="mode.icon" />{{ mode.label }}
                      <i class="bi bi-check-lg ml-auto pl-4 text-(--primary)" :class="!!docPageView === mode.a4 ? 'opacity-100' : 'opacity-0'" aria-hidden="true" />
                    </button>

                    <div class="h-px bg-(--border-color) my-1" />
                    <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="showDocShare = true">
                      <i class="bi bi-send" />Partager
                    </button>
                    <button v-if="canShareLink" type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="showDocLink = true">
                      <i class="bi bi-link-45deg" />Lien de téléchargement
                    </button>
                    <button v-if="canManageFileAccess" type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="showDocAccess = true">
                      <i class="bi bi-shield-lock" />Gérer les accès
                    </button>
                    <DropDownSubmenu label="Exporter" icon="bi-box-arrow-up">
                      <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" :disabled="docExporting" @click="exportDoc('pdf')">
                        <i class="bi bi-file-earmark-pdf" />PDF
                      </button>
                      <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" :disabled="docExporting" @click="exportDoc('html')">
                        <i class="bi bi-filetype-html" />HTML
                      </button>
                      <button type="button" class="dropdown-item-annimate dropdown-item-style gap-2" @click="docEditor?.copyMarkdown()">
                        <i class="bi bi-markdown" />Copier en Markdown
                      </button>
                    </DropDownSubmenu>
                  </template>
                </DropDown>
                <button
                  @click="downloadFile(file.id)"
                  class="p-2 rounded-lg hover:bg-(--text)/5 text-(--text2) hover:text-(--text) active:scale-90 transition-all duration-200 ml-2"
                  title="Télécharger"
                >
                  <i class="bi bi-download text-lg" />
                </button>

                <button 
                  @click="showDeleteConfirm = true"
                  class="p-2 rounded-lg hover:bg-red-500/10 text-(--text2) hover:text-red-500 active:scale-90 transition-all duration-200"
                  title="Supprimer"
                >
                  <i class="bi bi-trash3 text-lg" />
                </button>

                <button 
                  @click="closeViewer"
                  class="p-2 rounded-lg hover:bg-(--text)/5 text-(--text2) hover:text-(--text) active:scale-90 transition-all duration-200 ml-2"
                >
                  <i class="bi bi-x-lg text-xl" />
                </button>
              </div>
            </div>

            <!-- Content -->
            <div class="flex-1 overflow-hidden flex items-center justify-center bg-(--bg2)/20 relative">
              <!-- Export d'un document en cours : mis en page sur l'appareil, ça peut prendre quelques secondes. -->
              <Transition name="fade-slide-in-up" :css="animationsEnabled">
                <div
                  v-if="docExporting"
                  class="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2.5 rounded-xl border border-(--border-color) bg-(--bg) shadow-xl text-sm text-(--text)"
                  role="status"
                  aria-live="polite"
                >
                  <span class="w-4 h-4 rounded-full border-2 border-(--primary) border-t-transparent animate-spin shrink-0" aria-hidden="true" />
                  {{ docExportFormat === 'pdf' ? 'Création du PDF…' : 'Création du fichier HTML…' }}
                </div>
              </Transition>
              
              <div v-if="isLoading" class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-(--bg)/50 z-10" role="status">
                <div class="w-8 h-8 rounded-full border-2 border-(--primary) border-t-transparent animate-spin"></div>
                <p v-if="dataFormat" class="text-sm text-(--text)">Chargement du fichier…</p>
              </div>

              <template v-if="isImage">
                <img :src="fileUrl" class="max-w-full max-h-full object-contain p-4" @load="isLoading = false" @error="handleError" />
              </template>

              <template v-else-if="isVideo">
                <video :src="fileUrl" controls autoplay class="max-w-full max-h-full p-4" @loadeddata="isLoading = false" @error="handleError"></video>
              </template>

              <template v-else-if="isAudio">
                <audio :src="fileUrl" controls autoplay class="w-full max-w-lg" @loadeddata="isLoading = false" @error="handleError"></audio>
              </template>

              <template v-else-if="isPdf">
                <div v-if="pdfBytes && me" class="w-full h-full flex flex-col text-left">
                  <SignatureRequestPanel
                    v-if="signatureContext"
                    ref="signaturePanel"
                    :org-id="signatureContext.orgId"
                    :file-id="file.id"
                    :workspace-id="signatureContext.workspaceId"
                    :file-name="file.originalName"
                    :from-name="memberName(me)"
                    :prepare="prepareSignaturePdf"
                    :zones="pdfZones"
                    @locked="onSignatureLock"
                    @reservations="pdfReservedZones = $event"
                    @released="reloadPdf"
                  />
                  <PdfEditor
                    ref="pdfEditor"
                    :key="pdfKey"
                    :file-id="file.id"
                    :bytes="pdfBytes"
                    :file-name="file.originalName"
                    :can-write="canEditPdf && !pdfSignatureLocked"
                    :can-sign="canEditPdf"
                    :reserved-zones="pdfReservedZones"
                    :save-signed-pdf="saveSignedPdf"
                    :user-id="me"
                    :collaborative="!!loadedMeta && isCollaborative(loadedMeta)"
                    :kek-at="(keyVersion: number) => fileWriteKekOf({ ...loadedMeta!, keyVersion })"
                    :key-version="() => loadedMeta!.keyVersion"
                    :display-name="memberName"
                    :save-pdf="savePdf"
                    :on-peer-saved="onPdfPeerSaved"
                    :can-request-signature="!!signatureContext"
                    :panel="pdfPanel"
                    :file-info="fileInfo"
                    :can-manage-access="canManageFileAccess"
                    @update:panel="pdfPanel = $event"
                    class="flex-1 min-h-0"
                    @status="pdfStatus = $event"
                    @conflict="showBoardConflict = true"
                    @request-signature="signaturePanel?.openRequest()"
                    @zones="pdfZones = $event"
                  />
                </div>
                <div v-else-if="hasError" class="flex flex-col items-center gap-4 p-8 text-center">
                  <i class="bi bi-file-earmark-pdf text-6xl text-(--text2)" />
                  <p class="text-(--text2)">Le PDF n'a pas pu être ouvert.</p>
                  <button @click="downloadFile(file.id)" class="default mt-4 gap-2">
                    <i class="bi bi-download" />
                    Télécharger le fichier
                  </button>
                </div>
              </template>

              <template v-else-if="isWhiteboard">
                <div v-if="boardInitial" class="w-full h-full flex text-left">
                  <div
                    class="flex-1 min-w-0 h-full"
                    @pointerdown.capture="boardTouched = true"
                    @keydown.capture="boardTouched = true"
                  >
                    <ExcalidrawHost
                      :key="boardKey"
                      :initial-data="boardInitial"
                      :read-only="!canEditBoard"
                      :name="boardName"
                      :collaborating="boardLive"
                      @ready="onBoardReady"
                      @change="onBoardChange"
                      @pointer="onBoardPointer"
                    />
                  </div>
                  <Transition name="presence-slide" :css="animationsEnabled">
                    <BoardSidePanel
                      v-if="boardPanel && boardReady"
                      :mode="boardPanel"
                      :frames="boardFrameList"
                      :stats="boardStatsData"
                      :people="boardPresence.people.value"
                      :collaborative="!!loadedMeta && isCollaborative(loadedMeta)"
                      :can-write="canEditBoard"
                      :live="boardLive ? boardPeerCount + 1 : 0"
                      :info="fileInfo"
                      @update:mode="boardPanel = $event"
                      @close="boardPanel = null"
                      @go="goToBoardFrame"
                      @profile="boardPresence.openPeerProfile"
                      @locate="locateBoardPeer"
                      @set-access="boardPresence.setAccess"
                    />
                  </Transition>
                </div>
                <div v-else-if="hasError" class="flex flex-col items-center gap-4 p-8 text-center">
                  <i class="bi bi-easel2 text-6xl text-(--text2)" />
                  <p class="text-(--text2)">{{ boardError || "Le tableau blanc n'a pas pu être ouvert." }}</p>
                  <button @click="downloadFile(file.id)" class="default mt-4 gap-2">
                    <i class="bi bi-download" />
                    Télécharger le fichier
                  </button>
                </div>
              </template>

              <template v-else-if="isMarkdown">
                <DocEditor
                  v-if="docReady && loadedMeta && me"
                  ref="docEditor"
                  :key="docKey"
                  :file-id="file.id"
                  :user-id="me"
                  :markdown="fileContent"
                  :can-write="canEditDoc"
                  :collaborative="isCollaborative(loadedMeta)"
                  :kek-at="(keyVersion: number) => fileWriteKekOf({ ...loadedMeta!, keyVersion })"
                  :key-version="() => loadedMeta!.keyVersion"
                  :display-name="memberName"
                  :save-markdown="saveMarkdown"
                  :upload-image="uploadDocImage"
                  v-model:panel="docPanel"
                  :page-view="!!docPageView"
                  :can-manage-access="canManageFileAccess"
                  :info="{ size: file.size, createdAt: file.createdAt, updatedAt: file.updatedAt }"
                  class="w-full h-full text-left"
                  @status="docStatus = $event"
                  @open-ref="openDocRef"
                  @conflict="showBoardConflict = true"
                  @reload="reloadDoc"
                  @error="onDocError"
                />
                <div v-else-if="hasError" class="flex flex-col items-center gap-4 p-8 text-center">
                  <i class="bi bi-file-earmark-text text-6xl text-(--text2)" />
                  <p class="text-(--text2)">{{ docError || "Le document n'a pas pu être ouvert." }}</p>
                  <button @click="downloadFile(file.id)" class="default mt-4 gap-2">
                    <i class="bi bi-download" />
                    Télécharger le fichier
                  </button>
                </div>
              </template>

              <template v-else-if="isOffice">
                <OfficeEditor
                  v-if="officeBytes && loadedMeta && me && officeKind"
                  ref="officeEditor"
                  :key="officeKey"
                  :kind="officeKind"
                  :file-id="file.id"
                  :user-id="me"
                  :bytes="officeBytes"
                  :file-name="file.originalName"
                  :can-write="canEditOffice"
                  :collaborative="isCollaborative(loadedMeta)"
                  :kek-at="(keyVersion: number) => fileWriteKekOf({ ...loadedMeta!, keyVersion })"
                  :key-version="() => loadedMeta!.keyVersion"
                  :display-name="memberName"
                  :save-file="saveOffice"
                  :on-peer-saved="onPdfPeerSaved"
                  class="w-full h-full text-left"
                  @status="officeStatus = $event"
                  @conflict="showBoardConflict = true"
                  @reload="reloadOffice"
                  @error="onOfficeError"
                />
                <div v-else-if="hasError" class="flex flex-col items-center gap-4 p-8 text-center">
                  <i class="bi text-6xl text-(--text2)" :class="officeKind === 'xlsx' ? 'bi-file-earmark-excel' : 'bi-file-earmark-word'" />
                  <p class="text-(--text2)">{{ officeError || "Le document n'a pas pu être ouvert." }}</p>
                  <button @click="downloadFile(file.id)" class="default mt-4 gap-2">
                    <i class="bi bi-download" />
                    Télécharger le fichier
                  </button>
                </div>
              </template>

              <template v-else-if="isSqliteFile">
                <DataViewer
                  v-if="dataBytes"
                  format="sqlite"
                  :filename="file.originalName"
                  :bytes="dataBytes"
                  class="w-full h-full"
                />
                <div v-else-if="hasError" class="flex flex-col items-center gap-4 p-8 text-center">
                  <i class="bi bi-database-x text-6xl text-(--text2)" />
                  <p class="text-(--text2)">La base de données n'a pas pu être ouverte.</p>
                  <button @click="downloadFile(file.id)" class="default mt-4 gap-2">
                    <i class="bi bi-download" />
                    Télécharger le fichier
                  </button>
                </div>
              </template>

              <template v-else-if="isTextFile && dataFormat && dataView === 'table'">
                <DataViewer
                  v-if="!isLoading && !hasError"
                  :format="dataFormat"
                  :filename="file.originalName"
                  :text="fileContent"
                  class="w-full h-full"
                />
              </template>

              <template v-else-if="isJsonMap && jsonView === 'map'">
                <JsonMapViewer
                  v-if="!isLoading && !hasError"
                  :text="fileContent"
                  :filename="file.originalName"
                  class="w-full h-full"
                  @show-text="jsonView = 'text'"
                />
              </template>

              <template v-else-if="isTextFile">
                <CodeEditor
                  v-model="fileContent"
                  v-model:panel="codePanel"
                  :filename="file.originalName"
                  :mime-type="file.mimeType"
                  :read-only="isSaving"
                  :info="fileInfo"
                  class="w-full h-full text-left"
                />
              </template>

              <template v-else>
                <div class="flex flex-col items-center gap-4 p-8 text-center">
                  <i class="bi bi-file-earmark-x text-6xl text-(--text2)" />
                  <p class="text-(--text2)">L'aperçu n'est pas disponible pour ce type de fichier.</p>
                  <button @click="downloadFile(file.id)" class="default mt-4 gap-2">
                    <i class="bi bi-download" />
                    Télécharger le fichier
                  </button>
                </div>
              </template>

            </div>

            <!-- Footer info -->
            <div class="px-6 py-3 bg-(--bg2)/40 border-t border-(--border-color) flex justify-between items-center shrink-0 text-xs text-(--text2) font-semibold uppercase tracking-wider">
              <span>{{ file.mimeType }}</span>
              <span>{{ formatSize(file.size) }}</span>
            </div>

    </div>
  </Window>

  <ConfirmDelete
      :show="showDeleteConfirm"
      @confirm="confirmDeleteFile"
      @cancel="showDeleteConfirm = false"
      :itemName="file.originalName"
      itemType="le fichier"
  />

  <Popup :isOpen="showBoardConflict" :z-index="2600" @close="showBoardConflict = false">
    <template #title>{{ isMarkdown || isOffice ? 'Document modifié entre-temps' : isPdf ? 'PDF modifié entre-temps' : 'Tableau modifié entre-temps' }}</template>
    <p class="text-(--text) text-sm">
      Quelqu'un a enregistré <strong>{{ $pf(file.originalName) }}</strong> pendant que vous le modifiiez.
      Vos modifications n'ont pas été enregistrées, pour ne pas écraser les siennes.
    </p>
    <p v-if="isPdf" class="text-(--text2) text-sm mt-3">
      Recharger le PDF affiche sa dernière version et abandonne les modifications que vous n'avez pas
      enregistrées : il faudra les refaire sur cette version.
    </p>
    <p v-else-if="isOffice" class="text-(--text2) text-sm mt-3">
      Recharger le document affiche sa dernière version et abandonne vos modifications. Pour les garder,
      téléchargez d'abord une copie (Fichier › Enregistrer une copie).
    </p>
    <p v-else-if="isMarkdown" class="text-(--text2) text-sm mt-3">
      Recharger le document affiche sa dernière version et abandonne vos modifications. Pour les garder,
      copiez-les d'abord.
    </p>
    <p v-else class="text-(--text2) text-sm mt-3">
      Recharger le tableau affiche sa dernière version et abandonne vos modifications. Pour les garder,
      exportez-les d'abord depuis le menu du tableau.
    </p>
    <template #footer>
      <button @click="showBoardConflict = false" class="default">Continuer sans enregistrer</button>
      <button @click="isOffice ? reloadOffice() : isMarkdown ? reloadDoc() : isPdf ? reloadPdf() : reloadBoard()" class="danger">{{ isMarkdown || isOffice ? 'Recharger le document' : isPdf ? 'Recharger le PDF' : 'Recharger le tableau' }}</button>
    </template>
  </Popup>

  <FileViewer
    v-if="refFile"
    :is-open="refFileOpen"
    :file="refFile"
    show-parent-folder
    @close="refFileOpen = false"
  />

  <!-- Partage du document (menu ⋯) : les mêmes fenêtres que le gestionnaire de fichiers, au-dessus de la visionneuse. -->
  <ShareToTargetModal
    :show="showDocShare"
    :preview="{ icon: getFileInfo(file).icon + ' ' + getFileInfo(file).color, title: $pf(file.originalName) }"
    :send="(target, note) => shareReference(target, { kind: 'file', id: file.id }, note)"
    @close="showDocShare = false"
  />
  <Teleport to="body">
    <ShareLinkModal
      v-if="openedOrg?.id"
      :show="showDocLink"
      :org-id="openedOrg.id"
      item-type="file"
      :item-id="file.id"
      :item-name="file.originalName"
      :z-index="2600"
      @close="showDocLink = false"
    />
    <ManageAccessModal
      v-if="file.workspaceId"
      :show="showDocAccess"
      item-type="file"
      :item-id="file.id"
      :item-name="file.originalName"
      :space-id="file.workspaceId"
      :z-index="2600"
      @close="showDocAccess = false"
      @saved="docEditor?.refreshAccess()"
    />
  </Teleport>

  <Popup :isOpen="showUnsavedConfirm" :z-index="2600" @close="showUnsavedConfirm = false">
    <template #title>Modifications non enregistrées</template>
    <p class="text-(--text) text-sm">
      Vous avez des modifications non enregistrées sur <strong>{{ $pf(file.originalName) }}</strong>.
      Si vous fermez maintenant, elles seront perdues.
    </p>
    <template #footer>
      <button @click="showUnsavedConfirm = false" class="default">Annuler</button>
      <button @click="confirmCloseWithoutSaving" class="danger">Fermer sans enregistrer</button>
    </template>
  </Popup>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import { navigateToReference, revealFileInFiles } from '@/composables/useReferenceNavigation';
import { ref, shallowRef, computed, watch, onMounted, onUnmounted, defineAsyncComponent } from 'vue';
import type { StoredFile } from '@/types/types';
import { getFileInfo } from '@/assets/utils/getFileIcon';
import { downloadFile, fetchDecryptedFile, fetchFileMetadata, fileErrorMessage, fileWriteKekOf, isFileKeyWritable, type FileMetadata } from '@/assets/utils/downloadFile';
import uploadFile, { replaceFileContent } from '@/assets/uploadFile';
import { assertWriteUnderOpeningKey, keyScopeOf } from '@/assets/utils/fileKeys';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import Window from '@/components/windows/Window.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import Popup from '@/components/Popup.vue';
import { keycloak } from '@/assets/keycloak';
import { usePermissions } from '@/composables/usePermissions';
import { loadExcalidraw, type ExcalidrawRuntime } from '@/components/whiteboard/excalidrawLoader';
import { BoardFileError, WHITEBOARD_MIME, encodeBoard, isWhiteboardFile, parseBoard } from '@/services/whiteboard/boardFile';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import type { BoardSession } from '@/composables/useBoardSession';
import type { DocEditorStatus } from '@/components/docEditor/DocEditor.vue';
import type { OfficeKind } from '@/components/officeEditor/OfficeEditor.vue';
import type { DocPanelMode } from '@/components/docEditor/DocInfoPanel.vue';
import type { PdfEditorStatus } from '@/components/pdfEditor/PdfEditor.vue';
import SignatureRequestPanel from '@/components/pdfEditor/signature/SignatureRequestPanel.vue';
import BoardSidePanel, { type BoardPanelMode } from '@/components/whiteboard/BoardSidePanel.vue';
import type { PdfPanelMode } from '@/components/pdfEditor/PdfSidePanel.vue';
import type { CodePanelMode } from '@/components/codeEditor/CodeSidePanel.vue';
import { boardFrames, boardStats, type BoardElementLike, type BoardFileLike } from '@/services/whiteboard/boardStats';
import { usePresencePeople } from '@/composables/usePresencePeople';
import type { WorkspaceZone } from '@/components/pdfEditor/signature/signatureZones';
import { uploadSelfSignedPdf } from '@/services/pdfEditor/selfSignedUpload';
import type { PreparedPdf } from '@/services/pdfEditor/signatureRequests';
import DropDown from '@/components/DropDown.vue';
import DropDownSubmenu from '@/components/DropDownSubmenu.vue';
import { officeEnabled, openedOrg } from '@/assets/var';
import { BETA_NOTICE } from '@/views/OrgSpace/views/settings/orgModules';

// Excalidraw et React ne sont chargés qu'à l'ouverture d'un tableau.
const ExcalidrawHost = defineAsyncComponent(() => import('@/components/whiteboard/ExcalidrawHost.vue'));
// Tiptap et Yjs, à l'ouverture d'un document Markdown seulement.
const DocEditor = defineAsyncComponent(() => import('@/components/docEditor/DocEditor.vue'));
// PDFium (WebAssembly) et EmbedPDF, à l'ouverture d'un PDF seulement.
const PdfEditor = defineAsyncComponent(() => import('@/components/pdfEditor/PdfEditor.vue'));
// Module Office (bêta) : chargé seulement à l'ouverture d'un document Word ou Excel.
const OfficeEditor = defineAsyncComponent(() => import('@/components/officeEditor/OfficeEditor.vue'));
// CodeMirror et la grammaire du langage, à l'ouverture d'un fichier texte ou de code seulement.
const CodeEditor = defineAsyncComponent(() => import('@/components/codeEditor/CodeEditor.vue'));
// sql.js (WebAssembly) et Tabulator, à l'ouverture d'un fichier de données (CSV, TSV, SQL, SQLite) seulement.
const DataViewer = defineAsyncComponent(() => import('@/components/dataViewer/DataViewer.vue'));
// markmap (carte mentale), à l'ouverture d'un fichier JSON seulement.
const JsonMapViewer = defineAsyncComponent(() => import('@/components/jsonMap/JsonMapViewer.vue'));

import { ensureRefCard } from '@/composables/useReferenceCards';
import useSettingsItem from '@/composables/useSettingsItem';
import useMotion from '@/composables/useMotion';
import ShareToTargetModal from '@/components/common/ShareToTargetModal.vue';
import { extensionOf, findTextFormat } from '@/assets/utils/textFileFormats';
import { dataFormatOf } from '@/services/dataViewer/dataFormats';
import { isJsonMapFile } from '@/services/jsonMap/jsonTree';
import ShareLinkModal from '@/components/shareLinks/ShareLinkModal.vue';
import ManageAccessModal from '@/components/permissions/ManageAccessModal.vue';
import { shareReference } from '@/composables/useShareReference';
import { useShareLinkAction } from '@/composables/useShareLinkAction';

const props = defineProps<{
  file: StoredFile;
  isOpen: boolean;
  // Bouton « Ouvrir le dossier parent » (fichier cité via & dans un message).
  showParentFolder?: boolean;
}>();

const emit = defineEmits(['close', 'updated', 'deleted']);

const router = useRouter();
const openParentFolder = () => {
  if (!props.file.workspaceId) return;
  emit('close');
  revealFileInFiles(router, { id: props.file.id, spaceId: props.file.workspaceId });
};
const toast = useToast();

const isLoading = ref(true);
const isSaving = ref(false);
const hasError = ref(false);
const showDeleteConfirm = ref(false);
const showUnsavedConfirm = ref(false);

const fileContent = ref('');
const originalFileContent = ref('');

// Aperçu (image, PDF) : contenu déchiffré localement, exposé en URL blob:.
const previewUrl = ref<string | null>(null);
const fileUrl = computed(() => previewUrl.value ?? '');
// Métadonnées complètes (clé, contexte de chiffrement) lues au chargement :
// la sauvegarde rechiffre avec la même clé d'espace / de DM / de salon.
const loadedMeta = ref<FileMetadata | null>(null);
const fileKeyWritable = ref(true);
// Clé qui a réellement ouvert le fichier : toute ré-écriture se fait sous elle, jamais sous celle que des métadonnées
// renvoyées plus tard par le serveur désigneraient (un salon ne doit pas passer sous la clé d'espace).
let openedScope: string | null = null;
const keyContextOf = (m: FileMetadata) => ({ workspaceId: m.workspaceId, dmPeerId: m.dmPeerId, threadId: m.threadId });
const writeContext = (m: FileMetadata) => {
  const ctx = keyContextOf(m);
  assertWriteUnderOpeningKey(openedScope, ctx);
  return ctx;
};
const openFrom = (metadata: FileMetadata) => {
  loadedMeta.value = metadata;
  openedScope = keyScopeOf(keyContextOf(metadata));
};

// ── Fichiers de données ─────────────────────────────────────────────────────
// CSV, TSV et SQL s'ouvrent en tableau (DataViewer), avec une bascule vers le texte (CodeEditor) pour les modifier.
// Une base SQLite est binaire : tableau seulement, en lecture. Détection par extension (le MIME d'un .db varie).
const dataFormat = computed(() => dataFormatOf(props.file.originalName));
const isSqliteFile = computed(() => dataFormat.value === 'sqlite');
const dataView = ref<'table' | 'text'>('table');
const dataBytes = shallowRef<Uint8Array | null>(null);
const DATA_VIEWS = [
  { id: 'table', label: 'Tableau', icon: 'bi bi-table' },
  { id: 'text', label: 'Texte', icon: 'bi bi-code-slash' },
] as const;
const showDataTable = computed(() => isSqliteFile.value || (!!dataFormat.value && dataView.value === 'table'));

const isImage = computed(() => props.file.mimeType.startsWith('image/'));
const isPdf = computed(() => props.file.mimeType === 'application/pdf');
// Extension de code/texte connue : prime sur le mimeType, que le navigateur
// donne mal à l'envoi (.js en application/x-javascript ou vide, .ts en
// video/mp2t). Les fichiers déjà en base gardent ce mauvais mimeType.
const isTextByExtension = computed(() =>
  !!findTextFormat(extensionOf(props.file.originalName)) ||
  ['mjs', 'cjs', 'jsx', 'tsx', 'h', 'hpp', 'yaml', 'toml', 'markdown'].includes(extensionOf(props.file.originalName)));
const isVideo = computed(() => props.file.mimeType.startsWith('video/') && !isTextByExtension.value);
const isAudio = computed(() => props.file.mimeType.startsWith('audio/') && !isTextByExtension.value);
const isTextFile = computed(() => {
  const mime = props.file.mimeType;
  if (isSqliteFile.value) return false; // application/x-sqlite3 contient « sql » : ce n'est pas du texte
  return isTextByExtension.value ||
         mime.startsWith('text/') ||
         mime === 'application/x-javascript' ||
         mime === 'application/ecmascript' ||
         mime === 'application/json' ||
         mime === 'application/xml' ||
         mime === 'application/javascript' ||
         mime === 'application/x-sh' ||
         mime.includes('sql');
});

const fileExtension = computed(() => {
    return props.file.originalName.split('.').pop()?.toLowerCase() || '';
});

// Détection par extension, pas par mimeType : des .md déjà en base avant ce
// fix peuvent avoir un mimeType incorrect (application/octet-stream) — on ne
// veut pas dépendre de ça pour les reconnaître.
const isMarkdown = computed(() => ['md', 'markdown'].includes(fileExtension.value));
// Word (.docx) et Excel (.xlsx) : module Office de l'organisation (bêta), sinon pas d'aperçu.
// Pas de .xlsm/.docm : l'éditeur ne garde pas les macros, il changerait le fichier.
const OFFICE_KINDS: Record<string, OfficeKind> = { docx: 'docx', xlsx: 'xlsx' };
const officeKind = computed<OfficeKind | null>(() => (officeEnabled.value ? OFFICE_KINDS[fileExtension.value] ?? null : null));
const isOffice = computed(() => officeKind.value !== null);

// ── JSON ────────────────────────────────────────────────────────────────────
// Carte mentale par défaut (lecture), bascule vers le texte (CodeEditor) pour modifier. Pas pour un tableau blanc
// Excalidraw enregistré en .json.
const isJsonMap = computed(() => isTextFile.value && isJsonMapFile(props.file.originalName) && !isWhiteboard.value);
const jsonView = ref<'map' | 'text'>('map');
const JSON_VIEWS = [
  { id: 'map', label: 'Carte', icon: 'bi bi-diagram-3' },
  { id: 'text', label: 'Texte', icon: 'bi bi-code-slash' },
] as const;
const showJsonMap = computed(() => isJsonMap.value && jsonView.value === 'map');
// Avant les fichiers texte : un .excalidraw importé peut avoir le MIME application/json.
const isWhiteboard = computed(() => isWhiteboardFile(props.file.originalName, props.file.mimeType));

// ── Tableau blanc ───────────────────────────────────────────────────────────
const boardInitial = shallowRef<ExcalidrawInitialDataState | null>(null);
const boardKey = ref(0); // change => ExcalidrawHost remonté (rechargement après conflit)
const boardReady = ref(false);
const boardError = ref('');
const canEditBoard = ref(false);
const showBoardConflict = ref(false);
// Empreinte de la scène : courante, et celle du contenu enregistré.
const boardFingerprint = ref('');
const savedBoardFingerprint = ref('');
// Tant que l'utilisateur n'a pas touché au tableau, les changements viennent d'Excalidraw lui-même
// (polices chargées, textes remesurés) : ils deviennent la nouvelle référence, pas une modification.
const boardTouched = ref(false);
let boardApi: ExcalidrawImperativeAPI | null = null;
let excalidrawRt: ExcalidrawRuntime | null = null;
const boardName = computed(() => props.file.originalName.replace(/\.excalidraw$/i, ''));

// Collaboration en direct (fichiers de space et de salon) : voir useBoardSession.
const boardSession = shallowRef<BoardSession | null>(null);
const boardLive = computed(() => boardSession.value?.live.value ?? false);
const boardIsSaver = computed(() => boardSession.value?.isSaver.value ?? true);
const boardPeerCount = computed(() => boardSession.value?.peers.value.size ?? 0);

const isBoardDirty = computed(() => isWhiteboard.value && canEditBoard.value && boardFingerprint.value !== savedBoardFingerprint.value);
// À plusieurs, seul l'enregistreur élu a quelque chose « à enregistrer » : les autres modifications lui parviennent.
const isDirty = computed(() => {
  if (isWhiteboard.value) return isBoardDirty.value && (!boardLive.value || boardIsSaver.value);
  if (isPdf.value || isOffice.value) return false; // enregistrement automatique (PdfEditor, OfficeEditor)
  return isTextFile.value && !isMarkdown.value && fileContent.value !== originalFileContent.value;
});

const fingerprintOf = (elements: readonly OrderedExcalidrawElement[], appState: Pick<AppState, 'viewBackgroundColor'>, files: BinaryFiles) =>
  `${excalidrawRt!.excalidraw.hashElementsVersion(elements)}|${appState.viewBackgroundColor}|${Object.keys(files).length}`;

/**
 * Droit d'écrire, pour l'interface seulement (l'API refuse de toute façon) : même règle que
 * canWriteStoredFile côté API. Propriétaire, sinon WRITE et UPLOAD sur le fichier ; une pièce
 * jointe de message, de MP ou de support n'est modifiable que par son auteur.
 */
const resolveCanWrite = async (meta: FileMetadata): Promise<boolean> => {
  // Clé dont l'origine n'est pas prouvée sur cet appareil : lecture seule, sans collaboration en direct.
  fileKeyWritable.value = await isFileKeyWritable(meta);
  if (!fileKeyWritable.value) return false;
  const me = keycloak.userInfo?.sub ?? keycloak.subject;
  if (me && props.file.ownerId === me) return true;
  if (meta.messageId || meta.dmMessageId || meta.supportMessageId || meta.supportTicketId) return false;
  if (!meta.orgId) return false;
  const { fetchPermissions } = usePermissions(ref(meta.orgId));
  const perms = await fetchPermissions(meta.workspaceId ?? undefined, undefined, meta.id);
  return !!perms?.WRITE && !!perms?.UPLOAD;
};

const loadBoard = async () => {
  isLoading.value = true;
  boardReady.value = false;
  boardError.value = '';
  boardApi = null;
  boardTouched.value = false;
  boardSaveFailed.value = false;
  boardDirtySince = 0;
  try {
    const [{ buffer, metadata }, rt] = await Promise.all([fetchDecryptedFile(props.file.id), loadExcalidraw()]);
    excalidrawRt = rt;
    openFrom(metadata);
    // Tout fichier lu passe par restore : migration des anciens formats, champs manquants réparés.
    const raw = parseBoard(new Uint8Array(buffer));
    const restored = rt.excalidraw.restore(raw as unknown as Parameters<typeof rt.excalidraw.restore>[0], null, null, { repairBindings: true });
    const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled } = restored.appState;
    canEditBoard.value = await resolveCanWrite(metadata);
    savedBoardFingerprint.value = fingerprintOf(restored.elements, restored.appState, restored.files);
    boardFingerprint.value = savedBoardFingerprint.value;
    boardInitial.value = {
      elements: restored.elements,
      appState: { viewBackgroundColor, gridSize, gridStep, gridModeEnabled },
      files: restored.files,
      scrollToContent: true,
    };
    boardKey.value++;
  } catch (err) {
    console.error('[FileViewer] lecture du tableau blanc', err);
    hasError.value = true;
    boardInitial.value = null;
    boardError.value = err instanceof BoardFileError ? err.message : fileErrorMessage(err, "Erreur lors du chargement du tableau blanc.");
    toast.show(boardError.value, 'error');
  } finally {
    isLoading.value = false;
  }
};

const onBoardReady = (api: ExcalidrawImperativeAPI) => {
  boardApi = api;
  boardReady.value = true;
  void startCollaboration();
};

const memberName = (userId: string): string => {
  const member = openedOrg.value?.members?.find((m) => m.userId === userId);
  const user = member?.user as { pseudo?: string; name?: string } | undefined;
  // Prénom et nom d'abord (curseurs, Présents) : le pseudo seulement à défaut.
  return user?.name || user?.pseudo || 'Membre';
};

/** Périmètre v1 : fichiers de space et de salon (ni MP, dont la clé fonctionne autrement, ni support). */
const isCollaborative = (meta: FileMetadata): boolean =>
  fileKeyWritable.value && !(meta.dmPeerId || meta.dmMessageId || meta.supportTicketId || meta.supportMessageId) && !!(meta.workspaceId || meta.threadId);

const startCollaboration = async () => {
  const meta = loadedMeta.value;
  const api = boardApi;
  const me = keycloak.userInfo?.sub ?? keycloak.subject;
  if (!meta || !api || !excalidrawRt || !me || boardSession.value) return;
  if (!isCollaborative(meta)) return;
  // Chargé avec le tableau seulement (rien dans le bundle de démarrage).
  const { useBoardSession } = await import('@/composables/useBoardSession');
  if (boardApi !== api || boardSession.value) return; // tableau rechargé ou fermé entre-temps
  const session = useBoardSession({
    fileId: meta.id,
    userId: me,
    excalidraw: excalidrawRt.excalidraw,
    api,
    kekAt: (keyVersion) => fileWriteKekOf({ ...loadedMeta.value!, keyVersion }),
    keyVersion: () => loadedMeta.value!.keyVersion,
    displayName: memberName,
    onCanWrite: (canWrite) => { canEditBoard.value = canWrite; },
    onEvicted: (reason) => {
      boardSession.value = null;
      canEditBoard.value = false;
      toast.show(reason === 'deleted' ? 'Ce tableau a été supprimé.' : "Vous n'avez plus accès à ce tableau.", 'warning');
    },
    onFailure: (message) => {
      boardSession.value = null;
      toast.show(message, 'warning');
    },
    save: (reason) => saveBoard({ silent: reason === 'interval' }),
    isDirty: () => isBoardDirty.value,
    onPeerSaved: (fingerprint) => {
      if (fingerprint === boardFingerprint.value) savedBoardFingerprint.value = fingerprint;
    },
    // Un changement reçu n'est pas un ajustement d'Excalidraw au chargement : il est à enregistrer.
    onRemoteChange: () => { boardTouched.value = true; },
  });
  boardSession.value = session;
  void session.start();
};

// ── Document Markdown ──────────────────────────────────────────────────────
const me = keycloak.userInfo?.sub ?? keycloak.subject ?? null;
const docEditor = ref<{
  leave: () => Promise<boolean>;
  saveNow: () => Promise<void>;
  exportPdf: (fileName: string) => Promise<void>;
  exportHtml: (fileName: string) => Promise<void>;
  copyMarkdown: () => Promise<void>;
  openSearch: () => void;
  refreshAccess: () => void;
  undo: () => boolean;
  redo: () => boolean;
  historyState: () => { canUndo: boolean; canRedo: boolean };
} | null>(null);
/** Annuler / Rétablir du menu ⋯ : état lu à chaque ouverture du menu. */
const docHistory = ref({ canUndo: false, canRedo: false });
const onDocMenu = (open: boolean) => {
  if (!open) return;
  docHistory.value = docEditor.value?.historyState() ?? { canUndo: false, canRedo: false };
  checkShareLink();
};
/** Partage depuis le menu ⋯ d'un document. */
const showDocShare = ref(false);
const showDocLink = ref(false);
const showDocAccess = ref(false);
const { canShareLink, checkShareLink } = useShareLinkAction(() => ({
  kind: 'file',
  id: props.file.id,
  ownerId: props.file.ownerId,
  attachment: !!(props.file.messageId || props.file.dmMessageId || (props.file as { taskId?: string }).taskId),
}));
/** Gérer les accès : réservé au propriétaire, sur un fichier d'espace (comme dans le gestionnaire de fichiers). */
const canManageFileAccess = computed(() => !!props.file.workspaceId && !!me && props.file.ownerId === me);

// ── Barre latérale (tous les types) ─────────────────────────────────────────
// Un état par type de fichier, rouvert sur le dernier onglet utilisé ; « En direct · N » ouvre Présents.
const boardPanel = ref<BoardPanelMode | null>(null);
const pdfPanel = ref<PdfPanelMode | null>(null);
const codePanel = ref<CodePanelMode | null>(null);
const lastBoardPanel = ref<BoardPanelMode>('frames');
const lastPdfPanel = ref<PdfPanelMode>('annotations');
const lastCodePanel = ref<CodePanelMode>('symbols');
watch(boardPanel, (mode) => { if (mode) lastBoardPanel.value = mode; });
watch(pdfPanel, (mode) => { if (mode) lastPdfPanel.value = mode; });
watch(codePanel, (mode) => { if (mode) lastCodePanel.value = mode; });
/** Fichier texte ou code ouvert dans CodeEditor (ni document, ni tableau, ni PDF, ni média). */
const isCodeFile = computed(() => isTextFile.value && !isMarkdown.value && !isWhiteboard.value && !isPdf.value
  && !isImage.value && !isVideo.value && !isAudio.value && !showDataTable.value && !showJsonMap.value);
const sidePanelAvailable = computed(() => {
  if (isWhiteboard.value) return boardReady.value;
  if (isPdf.value) return !!pdfStatus.value?.synced;
  if (isMarkdown.value) return !!docStatus.value?.synced;
  return isCodeFile.value && !isLoading.value && !hasError.value;
});
const sidePanelOpen = computed(() => {
  if (isWhiteboard.value) return !!boardPanel.value;
  if (isPdf.value) return !!pdfPanel.value;
  if (isMarkdown.value) return !!docPanel.value;
  return !!codePanel.value;
});
const sidePanelTitle = computed(() => {
  if (isWhiteboard.value) return 'Cadres, statistiques et présents';
  if (isPdf.value) return 'Annotations, signatures, infos et présents';
  if (isMarkdown.value) return 'Plan, statistiques et présents';
  return 'Symboles et infos';
});
const toggleSidePanel = () => {
  if (isWhiteboard.value) boardPanel.value = boardPanel.value ? null : lastBoardPanel.value;
  else if (isPdf.value) pdfPanel.value = pdfPanel.value ? null : lastPdfPanel.value;
  else if (isMarkdown.value) toggleDocPanel();
  else codePanel.value = codePanel.value ? null : lastCodePanel.value;
};
/** Ce que la fenêtre sait du fichier, pour l'onglet d'informations de chaque éditeur. */
const fileInfo = computed(() => ({ size: props.file.size, createdAt: props.file.createdAt, updatedAt: props.file.updatedAt }));

// Tableau : la scène relue à l'ouverture de la barre, puis au fil des changements (au plus toutes les 250 ms).
const boardScene = shallowRef<{ elements: readonly BoardElementLike[]; files: Readonly<Record<string, BoardFileLike | undefined>> }>({ elements: [], files: {} });
let boardSceneTimer: ReturnType<typeof setTimeout> | null = null;
const readBoardScene = () => {
  boardSceneTimer = null;
  if (!boardApi || !boardPanel.value) return;
  boardScene.value = { elements: boardApi.getSceneElements(), files: boardApi.getFiles() };
};
const scheduleBoardScene = () => {
  if (boardPanel.value && !boardSceneTimer) boardSceneTimer = setTimeout(readBoardScene, 250);
};
watch([boardPanel, boardReady], ([mode, ready]) => { if (mode && ready) readBoardScene(); });
const boardFrameList = computed(() => boardFrames(boardScene.value.elements));
const boardStatsData = computed(() => boardStats(boardScene.value.elements, boardScene.value.files));
/** Un cadre cliqué : la vue se cadre dessus. */
const goToBoardFrame = (frameId: string) => {
  const frame = boardApi?.getSceneElements().find((e) => e.id === frameId);
  if (!boardApi || !frame) return void toast.show("Ce cadre n'existe plus.", 'info');
  boardApi.scrollToContent(frame, { fitToContent: true, animate: true });
};

const boardPresence = usePresencePeople({
  fileId: () => props.file.id,
  userId: () => me ?? '',
  canWrite: () => canEditBoard.value,
  peers: () => boardSession.value?.peers.value.values() ?? [],
  displayName: memberName,
  canManageAccess: () => canManageFileAccess.value,
  active: () => boardPanel.value === 'people' && isWhiteboard.value,
  hasCursor: (userId) => boardSession.value?.pointerOwners.value.has(userId) ?? false,
});
const locateBoardPeer = (userId: string) => {
  if (!boardSession.value?.locate(userId)) toast.show("Son curseur n'est plus sur le tableau.", 'info');
};
/** Affichage des documents en pages A4 (aperçu de l'export PDF), retenu d'une ouverture à l'autre. */
const { Item: docPageView } = useSettingsItem('docPageView', false);
/** Panneau latéral du document (plan, statistiques, présents), fermé par défaut ; rouvert sur le dernier onglet. */
const docPanel = ref<DocPanelMode | null>(null);
const lastDocPanel = ref<DocPanelMode>('outline');
watch(docPanel, (mode) => { if (mode) lastDocPanel.value = mode; });
const toggleDocPanel = () => { docPanel.value = docPanel.value ? null : lastDocPanel.value; };
const DOC_LAYOUTS = [
  { a4: false, label: 'Page infinie', icon: 'bi-file-earmark-text' },
  { a4: true, label: 'Format A4', icon: 'bi-file-earmark-break' },
] as const;
const docReady = ref(false);
const docKey = ref(0);
const docStatus = ref<DocEditorStatus | null>(null);
/** Fichier cité dans le document et ouvert par-dessus lui, sans le quitter (comme une carte de fichier d'un message). */
const refFile = ref<StoredFile | null>(null);
const refFileOpen = ref(false);
/**
 * Référence cliquée dans un document. Un fichier s'ouvre par-dessus ; pour le reste, on ferme (dernières
 * modifications enregistrées), puis on y va.
 */
const openDocRef = async (ref: { kind: string; id: string; spaceId?: string | null }) => {
  if (ref.kind === 'file') {
    if (ref.id === props.file.id) return;
    const target = await ensureRefCard('file', ref.id);
    if (!target) return void toast.show("Ce fichier n'est pas accessible.", 'warning');
    refFile.value = target;
    refFileOpen.value = true;
    return;
  }
  if (docEditor.value && !(await docEditor.value.leave())) { showUnsavedConfirm.value = true; return; }
  emit('close');
  const orgId = openedOrg.value?.id;
  if (ref.kind === 'space') {
    if (orgId) router.push({ name: 'SpaceView', params: { orgId, spaceId: ref.id } });
  } else if (ref.kind === 'thread' || ref.kind === 'task' || ref.kind === 'file' || ref.kind === 'folder') {
    navigateToReference(router, { kind: ref.kind, id: ref.id, spaceId: ref.spaceId ?? undefined });
  }
};
/** Image ajoutée à un document d'espace : fichier chiffré rangé dans le même dossier (mêmes droits que le document). */
const uploadDocImage = computed(() => {
  const workspaceId = loadedMeta.value ? loadedMeta.value.workspaceId : props.file.workspaceId;
  if (!workspaceId) return undefined;
  return async (image: File): Promise<string> => {
    const created = await uploadFile(image, { workspaceId, ...(props.file.folderId ? { folderId: props.file.folderId } : {}) });
    return String(created.id);
  };
});
const docExporting = ref(false);
const docExportFormat = ref<'pdf' | 'html'>('pdf');
const { animationsEnabled } = useMotion();
const exportDoc = async (format: 'pdf' | 'html') => {
  if (!docEditor.value || docExporting.value) return;
  docExportFormat.value = format;
  docExporting.value = true;
  try {
    await (format === 'pdf' ? docEditor.value.exportPdf(props.file.originalName) : docEditor.value.exportHtml(props.file.originalName));
  } finally { docExporting.value = false; }
};
const docError = ref('');
const canEditDoc = ref(false);

/** Remplace le fichier (rechiffré côté client), refusé avec `file_changed` s'il a changé depuis notre lecture. */
const saveMarkdown = async (markdown: string): Promise<void> => {
  const meta = loadedMeta.value;
  if (!meta) throw new Error('Document non chargé.');
  const updatedMetadata = await replaceFileContent(
    props.file.id,
    new Blob([markdown], { type: 'text/markdown' }),
    props.file.originalName,
    writeContext(meta),
    { expectedBlobId: meta.blobId },
  );
  loadedMeta.value = updatedMetadata?.blobId ? { ...meta, ...updatedMetadata } : await fetchFileMetadata(props.file.id);
  fileContent.value = markdown;
  originalFileContent.value = markdown;
  emit('updated', updatedMetadata);
};

const onDocError = (message: string) => {
  docError.value = message;
  docReady.value = false;
  hasError.value = true;
};

/** Dernière version du fichier, éditeur remonté (conflit, session qui suit une autre version). */
const reloadDoc = async () => {
  showBoardConflict.value = false;
  hasError.value = false;
  docReady.value = false;
  docStatus.value = null;
  await fetchTextContent();
  docKey.value++;
};

const onBoardPointer = (payload: Parameters<BoardSession['onPointer']>[0]) => boardSession.value?.onPointer(payload);

/**
 * Le fichier a été enregistré par quelqu'un d'autre pendant la session : sa version est fusionnée dans la
 * scène (reconcileElements, la plus récente de chaque élément l'emporte) avant d'enregistrer à nouveau.
 * Rien de ce qu'il contenait n'est écrasé.
 */
const mergeLatestBoard = async (api: ExcalidrawImperativeAPI) => {
  const { buffer, metadata } = await fetchDecryptedFile(props.file.id);
  const restored = excalidrawRt!.excalidraw.restore(parseBoard(new Uint8Array(buffer)) as unknown as Parameters<NonNullable<typeof excalidrawRt>['excalidraw']['restore']>[0], null, null, { repairBindings: true });
  const merged = excalidrawRt!.excalidraw.reconcileElements(api.getSceneElementsIncludingDeleted(), restored.elements as RemoteExcalidrawElement[], api.getAppState());
  api.updateScene({ elements: merged, captureUpdate: excalidrawRt!.excalidraw.CaptureUpdateAction.NEVER });
  const files = Object.values(restored.files);
  if (files.length) api.addFiles(files);
  openFrom(metadata);
};

const onBoardChange = (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
  if (!excalidrawRt) return;
  scheduleBoardScene();
  boardSession.value?.onLocalChange(elements, appState, files);
  const fingerprint = fingerprintOf(elements, appState, files);
  if (fingerprint === boardFingerprint.value) return;
  boardFingerprint.value = fingerprint;
  if (!boardTouched.value) savedBoardFingerprint.value = fingerprint;
};

// Enregistrement automatique (comme le PDF) : peu après la dernière modification, au plus tard
// BOARD_SAVE_MAX_MS après la première ; à plusieurs, seul l'élu enregistre.
const BOARD_SAVE_IDLE_MS = 2000;
const BOARD_SAVE_MAX_MS = 10_000;
let boardSaveTimer: ReturnType<typeof setTimeout> | null = null;
let boardDirtySince = 0;
const boardSaveFailed = ref(false);
const boardCanSave = computed(() => canEditBoard.value && boardReady.value && (!boardLive.value || boardIsSaver.value) && !showBoardConflict.value);

const clearBoardSaveTimer = () => {
  if (boardSaveTimer) clearTimeout(boardSaveTimer);
  boardSaveTimer = null;
};

function scheduleBoardSave(): void {
  if (!isBoardDirty.value || !boardCanSave.value) {
    if (!isBoardDirty.value) boardDirtySince = 0;
    clearBoardSaveTimer();
    return;
  }
  boardDirtySince ||= Date.now();
  clearBoardSaveTimer();
  const wait = Math.max(0, Math.min(BOARD_SAVE_IDLE_MS, boardDirtySince + BOARD_SAVE_MAX_MS - Date.now()));
  boardSaveTimer = setTimeout(() => { boardSaveTimer = null; void saveBoard({ silent: true }); }, wait);
}
watch([boardFingerprint, savedBoardFingerprint, boardCanSave], scheduleBoardSave);

const saveBoard = async (options: { silent?: boolean; retried?: boolean } = {}): Promise<void> => {
  const meta = loadedMeta.value;
  const api = boardApi;
  if (!meta || !api || !excalidrawRt || !isBoardDirty.value || isSaving.value) return;
  // À plusieurs, seul l'élu enregistre (un autre enregistrement entrerait en conflit avec le sien).
  if (boardLive.value && !boardIsSaver.value) return;

  const elements = api.getSceneElementsIncludingDeleted();
  const appState = api.getAppState();
  const files = api.getFiles();
  const fingerprint = fingerprintOf(elements, appState, files);
  let bytes: Uint8Array;
  try {
    // Format d'Excalidraw (« local ») : éléments supprimés et images orphelines retirés.
    const json = excalidrawRt.excalidraw.serializeAsJSON(api.getSceneElements(), appState, files, 'local');
    bytes = encodeBoard(json, JSON.parse(json).files ?? {});
  } catch (err) {
    toast.show(err instanceof BoardFileError ? err.message : "Le tableau n'a pas pu être préparé.", 'error');
    return;
  }

  isSaving.value = true;
  try {
    // Refusé par l'API (409 file_changed) si quelqu'un a enregistré depuis notre lecture : jamais d'écrasement.
    const updatedMetadata = await replaceFileContent(
      props.file.id,
      new Blob([bytes as BlobPart], { type: WHITEBOARD_MIME }),
      props.file.originalName,
      writeContext(meta),
      { expectedBlobId: meta.blobId },
    );
    loadedMeta.value = updatedMetadata?.blobId ? { ...meta, ...updatedMetadata } : await fetchFileMetadata(props.file.id);
    savedBoardFingerprint.value = fingerprint;
    boardSaveFailed.value = false;
    boardDirtySince = 0;
    if (!options.silent) toast.show('Tableau enregistré', 'success');
    emit('updated', updatedMetadata);
    void boardSession.value?.announceSaved(fingerprint);
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'file_changed') {
      if (boardSession.value && !options.retried) {
        // En session (même redevenu seul) : la version enregistrée par un autre participant est fusionnée,
        // puis nouvel essai (une fois).
        isSaving.value = false;
        try {
          await mergeLatestBoard(api);
        } catch (mergeError) {
          console.error('[FileViewer] fusion du tableau', mergeError);
          showBoardConflict.value = true;
          return;
        }
        return saveBoard({ ...options, retried: true });
      }
      showBoardConflict.value = true;
    } else {
      console.error('[FileViewer] sauvegarde du tableau', err instanceof Error ? err.message : 'erreur');
      // Une seule alerte par série d'échecs ; nouvel essai automatique un peu plus tard.
      if (!boardSaveFailed.value || !options.silent) toast.show(err instanceof Error && err.message ? err.message : 'Erreur lors de la sauvegarde.', 'error');
      boardSaveFailed.value = true;
      clearBoardSaveTimer();
      boardSaveTimer = setTimeout(() => { boardSaveTimer = null; void saveBoard({ silent: true }); }, BOARD_SAVE_MAX_MS);
      return;
    }
  } finally {
    isSaving.value = false;
  }
  // Modifié pendant l'envoi : l'enregistrement suivant est programmé.
  if (!boardSaveTimer) scheduleBoardSave();
};

const stopCollaboration = () => {
  clearBoardSaveTimer();
  boardSession.value?.stop();
  boardSession.value = null;
};

const reloadBoard = () => {
  showBoardConflict.value = false;
  hasError.value = false;
  stopCollaboration();
  loadBoard();
};
// ── PDF ─────────────────────────────────────────────────────────────────────
// Octets déchiffrés, gardés en mémoire le temps de la fenêtre : l'éditeur en prend une copie.
const pdfBytes = shallowRef<Uint8Array | null>(null);
const pdfKey = ref(0); // change => éditeur remonté (rechargement après conflit)
const pdfStatus = ref<PdfEditorStatus | null>(null);
const canEditPdf = ref(false);
const pdfEditor = ref<{
  prepareSignatureBase: () => Promise<Uint8Array>;
  saveNow: () => Promise<void>;
  leave: () => Promise<boolean>;
  isDirty: () => boolean;
  openSearch: () => void;
  consumeEscape: () => boolean;
} | null>(null);

const loadPdf = async () => {
  isLoading.value = true;
  pdfStatus.value = null;
  try {
    const { buffer, metadata } = await fetchDecryptedFile(props.file.id);
    openFrom(metadata);
    canEditPdf.value = await resolveCanWrite(metadata);
    pdfBytes.value = new Uint8Array(buffer);
    pdfKey.value++;
  } catch (err) {
    console.error('[FileViewer] lecture du PDF', err);
    hasError.value = true;
    pdfBytes.value = null;
    toast.show(fileErrorMessage(err, 'Erreur lors du chargement du PDF.'), 'error');
  } finally {
    isLoading.value = false;
  }
};

/** Rechiffre et remplace le PDF ; refusé (`file_changed`) si quelqu'un l'a enregistré depuis notre lecture. */
const savePdf = async (bytes: Uint8Array): Promise<string | null> => {
  const meta = loadedMeta.value;
  if (!meta) throw new Error('PDF non chargé.');
  const updatedMetadata = await replaceFileContent(
    props.file.id,
    new Blob([bytes as BlobPart], { type: 'application/pdf' }),
    props.file.originalName,
    writeContext(meta),
    { expectedBlobId: meta.blobId },
  );
  loadedMeta.value = updatedMetadata?.blobId ? { ...meta, ...updatedMetadata } : await fetchFileMetadata(props.file.id);
  // Un éditeur remonté (verrou de signature posé ou levé) rouvre la version enregistrée, zones comprises.
  pdfBytes.value = bytes;
  emit('updated', updatedMetadata);
  return loadedMeta.value?.blobId ?? null;
};

/** Un autre participant a enregistré : la version attendue au prochain enregistrement est la sienne. */
const onPdfPeerSaved = (blobId: string) => {
  const meta = loadedMeta.value;
  if (meta && blobId) loadedMeta.value = { ...meta, blobId };
};

// ── Word (module Office, bêta) ──────────────────────────────────────────────
const officeBytes = shallowRef<Uint8Array | null>(null);
const officeKey = ref(0); // change => éditeur remonté (rechargement après conflit)
const officeStatus = ref<DocEditorStatus | null>(null);
const officeError = ref('');
const canEditOffice = ref(false);
const officeEditor = ref<{ saveNow: () => Promise<void>; leave: () => Promise<boolean> } | null>(null);
const OFFICE_MIME: Record<OfficeKind, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const loadOffice = async () => {
  isLoading.value = true;
  officeStatus.value = null;
  officeError.value = '';
  try {
    const { buffer, metadata } = await fetchDecryptedFile(props.file.id);
    openFrom(metadata);
    canEditOffice.value = await resolveCanWrite(metadata);
    officeBytes.value = new Uint8Array(buffer);
    officeKey.value++;
  } catch (err) {
    console.error('[FileViewer] lecture du document Office', err);
    hasError.value = true;
    officeBytes.value = null;
    toast.show(fileErrorMessage(err, 'Erreur lors du chargement du document.'), 'error');
  } finally {
    isLoading.value = false;
  }
};

/** Rechiffre et remplace le document ; refusé (`file_changed`) si quelqu'un l'a enregistré depuis notre lecture. */
const saveOffice = async (bytes: Uint8Array): Promise<string | null> => {
  const meta = loadedMeta.value;
  if (!meta) throw new Error('Document non chargé.');
  const updatedMetadata = await replaceFileContent(
    props.file.id,
    new Blob([bytes as BlobPart], { type: OFFICE_MIME[officeKind.value ?? 'docx'] }),
    props.file.originalName,
    writeContext(meta),
    { expectedBlobId: meta.blobId },
  );
  loadedMeta.value = updatedMetadata?.blobId ? { ...meta, ...updatedMetadata } : await fetchFileMetadata(props.file.id);
  officeBytes.value = bytes;
  emit('updated', updatedMetadata);
  return loadedMeta.value?.blobId ?? null;
};

const onOfficeError = (message: string) => {
  officeError.value = message;
  officeBytes.value = null;
  hasError.value = true;
};

/** Dernière version du fichier, éditeur remonté (conflit, session qui suit une autre version). */
const reloadOffice = async () => {
  showBoardConflict.value = false;
  hasError.value = false;
  await loadOffice();
};

// ── Signature ───────────────────────────────────────────────────────────────
// Demande par lien : fichiers d'espace seulement (le secret du lien est gardé sous la clé d'espace).
const signaturePanel = ref<InstanceType<typeof SignatureRequestPanel> | null>(null);
const pdfSignatureLocked = ref(false);
const pdfZones = ref<WorkspaceZone[]>([]);
const pdfReservedZones = shallowRef<ReadonlyMap<string, string | null>>(new Map());
const signatureContext = computed(() => {
  const orgId = openedOrg.value?.id;
  const workspaceId = loadedMeta.value?.workspaceId;
  return orgId && workspaceId ? { orgId, workspaceId } : null;
});

/** Verrouillé par une demande en attente : l'éditeur rouvre en lecture seule (et inversement). */
const onSignatureLock = (locked: boolean) => {
  if (pdfSignatureLocked.value === locked) return;
  pdfSignatureLocked.value = locked;
  pdfKey.value++;
};

/** La version que le signataire prolongera : enregistrée, puis ses métadonnées exactes et sa clé. */
const prepareSignaturePdf = async (): Promise<PreparedPdf> => {
  const editor = pdfEditor.value;
  if (!editor) throw new Error('PDF non chargé.');
  const bytes = await editor.prepareSignatureBase();
  const meta = await fetchFileMetadata(props.file.id);
  if (!loadedMeta.value || meta.blobId !== loadedMeta.value.blobId) throw new Error('Le PDF a changé entre-temps : rechargez-le.');
  return { bytes, blobId: meta.blobId, encryptedFileKey: meta.encryptedFileKey, keyVersion: meta.keyVersion, kek: await fileWriteKekOf(meta) };
};

/**
 * PDF que l'on vient de signer : même clé, il prolonge la version lue (permis sous verrou, les autres
 * signataires prolongeront celle-ci). `file_changed` si quelqu'un a signé ou enregistré entre-temps.
 */
const saveSignedPdf = async (bytes: Uint8Array): Promise<string | null> => {
  const meta = loadedMeta.value;
  if (!meta) throw new Error('PDF non chargé.');
  await uploadSelfSignedPdf({ fileId: props.file.id, blobId: meta.blobId, encryptedFileKey: meta.encryptedFileKey, kek: await fileWriteKekOf(meta) }, bytes);
  loadedMeta.value = await fetchFileMetadata(props.file.id);
  pdfBytes.value = bytes;
  emit('updated', loadedMeta.value);
  // Une signature peut clore une demande (dernière zone) : le bandeau se relit.
  void signaturePanel.value?.refresh();
  return loadedMeta.value.blobId;
};

const reloadPdf = () => {
  showBoardConflict.value = false;
  hasError.value = false;
  loadPdf();
};

const formatSize = (bytes: number | bigint) => {
    if (bytes === 0 || bytes === 0n) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const numBytes = typeof bytes === 'bigint' ? Number(bytes) : bytes;
    const i = Math.floor(Math.log(numBytes) / Math.log(k));
    return parseFloat((numBytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const handleError = () => {
  isLoading.value = false;
  hasError.value = true;
};

const fetchTextContent = async () => {
  if (!isTextFile.value && !isMarkdown.value) return;
  isLoading.value = true;
  try {
    const { buffer, metadata } = await fetchDecryptedFile(props.file.id);
    openFrom(metadata);
    const text = new TextDecoder().decode(buffer);
    fileContent.value = text;
    originalFileContent.value = text;
    if (isMarkdown.value) {
      canEditDoc.value = await resolveCanWrite(metadata);
      docReady.value = true;
    }
  } catch (err) {
    console.error('[FileViewer] lecture du fichier texte', err);
    hasError.value = true;
    toast.show(fileErrorMessage(err, 'Erreur lors du chargement du fichier texte.'), 'error');
  } finally {
    isLoading.value = false;
  }
};

/** Base SQLite : octets déchiffrés passés tels quels à DataViewer (copie en mémoire, jamais réenregistrée). */
const loadDataBytes = async () => {
  isLoading.value = true;
  try {
    const { buffer, metadata } = await fetchDecryptedFile(props.file.id);
    openFrom(metadata);
    dataBytes.value = new Uint8Array(buffer);
  } catch (err) {
    console.error('[FileViewer] lecture de la base de données', err);
    hasError.value = true;
    dataBytes.value = null;
    toast.show(fileErrorMessage(err, 'Erreur lors du chargement de la base de données.'), 'error');
  } finally {
    isLoading.value = false;
  }
};

const loadPreview = async () => {
  isLoading.value = true;
  try {
    const { buffer, metadata } = await fetchDecryptedFile(props.file.id);
    openFrom(metadata);
    previewUrl.value = URL.createObjectURL(new Blob([buffer], { type: props.file.mimeType }));
  } catch (err) {
    console.error('[FileViewer] aperçu', err);
    hasError.value = true;
    toast.show(fileErrorMessage(err, 'Erreur de déchiffrement de l\'aperçu.'), 'error');
  } finally {
    isLoading.value = false;
  }
};

const saveContent = async () => {
  if (isWhiteboard.value) {
    clearBoardSaveTimer();
    return saveBoard();
  }
  if (isMarkdown.value) return docEditor.value?.saveNow();
  if (isOffice.value) return officeEditor.value?.saveNow();
  if (isPdf.value) {
    // Pas de test de isDirty ici : l'éditeur valide d'abord un trait ou une saisie en cours.
    // Ctrl+S : l'éditeur enregistre tout de suite (ou indique qui s'en charge dans la session).
    return pdfEditor.value?.saveNow();
  }
  if (fileContent.value === originalFileContent.value || isSaving.value) return;
  const meta = loadedMeta.value;
  if (!meta) return;

  isSaving.value = true;
  const saved = fileContent.value;
  try {
    // Rechiffré côté client (nouvelle DEK) et envoyé au CDN : le clair ne
    // quitte jamais l'appareil. Le fichier garde son identifiant.
    const updatedMetadata = await replaceFileContent(
      props.file.id,
      new Blob([saved], { type: props.file.mimeType }),
      props.file.originalName,
      writeContext(meta),
    );
    loadedMeta.value = { ...meta, ...updatedMetadata };
    originalFileContent.value = saved;
    toast.show('Fichier enregistré avec succès', 'success');
    emit('updated', updatedMetadata);
  } catch (err) {
    console.error('[FileViewer] sauvegarde', err);
    toast.show(err instanceof Error && err.message ? err.message : 'Erreur lors de la sauvegarde.', 'error');
  } finally {
    isSaving.value = false;
  }
};

const confirmDeleteFile = async () => {
  showDeleteConfirm.value = false;
  try {
    const res = await sfetch(`/api/cdn/${props.file.id}`, { method: 'DELETE' });
    if (res.ok) {
      toast.show('Fichier supprimé', 'success');
      emit('deleted', props.file.id);
      emit('close');
    } else {
      const errorData = await res.json();
      toast.show(errorData.error || 'Erreur lors de la suppression', 'error');
    }
  } catch (err) {
    toast.show('Erreur de connexion.', 'error');
  }
};

const load = () => {
  isLoading.value = true;
  hasError.value = false;
  if (isWhiteboard.value) {
    loadBoard();
  } else if (isSqliteFile.value) {
    loadDataBytes();
  } else if (isTextFile.value || isMarkdown.value) {
    fetchTextContent();
  } else if (isOffice.value) {
    loadOffice();
  } else if (isPdf.value) {
    loadPdf();
  } else if (isImage.value || isVideo.value || isAudio.value) {
    loadPreview();
  } else {
    isLoading.value = false; // pas d'aperçu
  }
};

const releasePreview = () => {
  pdfBytes.value = null;
  officeBytes.value = null;
  dataBytes.value = null;
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = null;
  }
};

watch(() => props.isOpen, (isOpen) => {
  if (isOpen) load();
  else releasePreview();
});

onMounted(() => {
  if (props.isOpen) load();
  window.addEventListener('keydown', handleKeydown);
});

const closeViewer = async () => {
  if (isPdf.value && pdfEditor.value) {
    // Les dernières modifications partent aux autres et sont enregistrées avant de fermer.
    if (await pdfEditor.value.leave()) return emit('close');
    showUnsavedConfirm.value = true;
    return;
  }
  if (isOffice.value && officeEditor.value) {
    // Les dernières modifications partent aux autres et sont enregistrées avant de fermer.
    if (await officeEditor.value.leave()) return emit('close');
    showUnsavedConfirm.value = true;
    return;
  }
  if (isMarkdown.value && docEditor.value) {
    // Les dernières modifications partent aux autres et sont enregistrées avant de fermer.
    if (await docEditor.value.leave()) return emit('close');
    showUnsavedConfirm.value = true;
    return;
  }
  const session = boardSession.value;
  if (session?.live.value) {
    // Les dernières modifications partent aux autres ; l'élu enregistre avant de partir.
    const othersWillSave = !session.isSaver.value;
    await session.leave();
    boardSession.value = null;
    if (othersWillSave || !isDirty.value) return emit('close');
  }
  if (isWhiteboard.value && isDirty.value) {
    // Les dernières modifications sont enregistrées avant de fermer (sans attendre le délai).
    clearBoardSaveTimer();
    await saveBoard({ silent: true });
  }
  if (isDirty.value) {
    showUnsavedConfirm.value = true;
  } else {
    emit('close');
  }
};

const confirmCloseWithoutSaving = () => {
  showUnsavedConfirm.value = false;
  emit('close');
};

const handleKeydown = (e: KeyboardEvent) => {
  // Un fichier cité est ouvert par-dessus : les raccourcis sont les siens.
  if (refFileOpen.value) return;
  if (e.key === 'Escape') {
    // Échap sert à Excalidraw (désélection, fermeture de ses menus) : il ne ferme pas la fenêtre.
    if (isWhiteboard.value && (e.target as Element | null)?.closest?.('.excalidraw')) return;
    // Idem dans un document (fermeture du menu « / », de la saisie d'un lien).
    if (isMarkdown.value && (e.target as Element | null)?.closest?.('.doc-editor, .doc-floating')) return;
    // Dans Word : Échap sert à l'éditeur (menus, boîtes de dialogue, sélection).
    if (isOffice.value && (e.target as Element | null)?.closest?.('.office-editor')) return;
    // Dans un PDF : fermeture de la recherche, fin d'une saisie, désélection, outil reposé.
    if (isPdf.value && pdfEditor.value?.consumeEscape()) return;
    // Dans l'éditeur de code : Échap déjà consommé (fermeture de la recherche, retour à un seul curseur). Pas de test
    // sur la cible : le panneau de recherche a déjà quitté le DOM quand l'événement arrive ici.
    if (isTextFile.value && e.defaultPrevented) return;
    closeViewer();
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    // Dans Word, Ctrl+S est celui de l'éditeur (Fichier › Enregistrer, même enregistrement).
    if (isOffice.value && (e.target as Element | null)?.closest?.('.office-editor')) return;
    saveContent();
  }
};

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown);
  releasePreview();
  stopCollaboration();
});
</script>

<style scoped>
/* Barre « Présents » : glisse depuis la droite comme le panneau des documents (sans fondu). */
.presence-slide-enter-active,
.presence-slide-leave-active { transition: width 0.34s cubic-bezier(0.32, 0.72, 0, 1); }
.presence-slide-enter-from,
.presence-slide-leave-to { width: 0 !important; }
</style>
