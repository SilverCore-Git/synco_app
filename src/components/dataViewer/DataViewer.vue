<template>
  <div class="data-viewer flex w-full h-full min-h-0 text-left text-(--text)">
    <!-- Tables et vues -->
    <aside v-if="tables.length > 1" class="hidden md:flex w-56 shrink-0 flex-col border-r border-(--border-color) bg-(--bg2)/40 min-h-0">
      <p class="px-4 pt-3 pb-2 text-xs font-semibold text-(--text2)">Tables et vues</p>
      <ul class="flex-1 overflow-y-auto px-2 pb-3">
        <li v-for="t in tables" :key="t.name">
          <button
            type="button"
            class="dv-table w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-left"
            :class="{ active: current === t.name }"
            :title="t.name"
            @click="openTable(t.name)"
          >
            <span class="flex items-center gap-2 min-w-0">
              <i :class="t.kind === 'view' ? 'bi bi-eye' : 'bi bi-table'" class="text-(--text2) shrink-0" />
              <span class="truncate">{{ t.name }}</span>
            </span>
            <span class="text-xs text-(--text2) tabular-nums shrink-0">{{ t.rows === null ? '?' : formatCount(t.rows) }}</span>
          </button>
        </li>
      </ul>
    </aside>

    <section class="flex-1 min-w-0 flex flex-col min-h-0">
      <!-- Barre d'outils -->
      <div class="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-(--border-color)">
        <select
          v-if="tables.length > 1"
          class="md:hidden h-9 rounded-lg border border-(--border-color) bg-(--bg2) px-2 text-sm"
          aria-label="Table affichée"
          :value="current ?? ''"
          @change="openTable(($event.target as HTMLSelectElement).value)"
        >
          <option v-if="current === null" value="">Résultat de la requête</option>
          <option v-for="t in tables" :key="t.name" :value="t.name">{{ t.name }}</option>
        </select>
        <h3 class="hidden md:block font-semibold text-sm truncate mr-auto">
          {{ current ?? 'Résultat de la requête' }}
        </h3>
        <div class="relative flex-1 md:flex-none min-w-40">
          <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs pointer-events-none" />
          <input
            v-model="search"
            type="search"
            class="h-9 w-full md:w-56 rounded-lg border border-(--border-color) bg-(--bg2) pl-8 pr-3 text-sm"
            placeholder="Rechercher partout…"
            aria-label="Rechercher dans toutes les colonnes"
            :disabled="!result"
          >
        </div>
        <select
          v-model="groupBy"
          class="h-9 max-w-48 rounded-lg border border-(--border-color) bg-(--bg2) px-2 text-sm"
          aria-label="Regrouper par colonne"
          :disabled="!result"
        >
          <option value="">Sans regroupement</option>
          <option v-for="(c, i) in result?.columns ?? []" :key="`${i}:${c}`" :value="`c${i}`">Regrouper par {{ c }}</option>
        </select>
        <button type="button" class="default h-9 px-3 rounded-lg gap-2 text-sm" title="Effacer filtres, tri et regroupement" :disabled="!result" @click="resetView">
          <i class="bi bi-funnel" /><span class="hidden lg:inline">Effacer</span>
        </button>
        <button type="button" class="default h-9 px-3 rounded-lg gap-2 text-sm" title="Copier les lignes affichées au format CSV" :disabled="!result" @click="copyCsv">
          <i :class="copied === 'ok' ? 'bi bi-check2' : copied === 'fail' ? 'bi bi-x-lg' : 'bi bi-clipboard'" />
          <span class="hidden lg:inline">{{ copied === 'ok' ? 'Copié' : copied === 'fail' ? 'Copie refusée' : 'Copier en CSV' }}</span>
        </button>
        <button
          type="button"
          class="default h-9 px-3 rounded-lg gap-2 text-sm"
          :class="{ 'text-(--primary)': sqlOpen }"
          :aria-pressed="sqlOpen"
          title="Requête SQL"
          @click="toggleSql"
        >
          <i class="bi bi-terminal" /><span class="hidden lg:inline">SQL</span>
        </button>
      </div>

      <!-- État -->
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 text-xs text-(--text2) min-h-7">
        <span v-if="result" class="tabular-nums">
          <template v-if="shownRows === totalRows">{{ formatCount(totalRows) }} ligne{{ totalRows > 1 ? 's' : '' }}</template>
          <template v-else>{{ formatCount(shownRows) }} sur {{ formatCount(totalRows) }} lignes après filtres</template>
          · {{ result.columns.length }} colonne{{ result.columns.length > 1 ? 's' : '' }}
        </span>
        <span v-if="result?.truncated" class="text-amber-500">
          <i class="bi bi-exclamation-triangle" /> Seules les {{ formatCount(MAX_ROWS) }} premières lignes sont chargées : filtrez en SQL pour voir la suite.
        </span>
        <span v-if="skipped" class="text-amber-500" :title="skippedError ?? undefined">
          <i class="bi bi-exclamation-triangle" /> {{ skipped }} instruction{{ skipped > 1 ? 's' : '' }} du script ignorée{{ skipped > 1 ? 's' : '' }} (syntaxe non prise en charge par SQLite).
        </span>
        <span class="ml-auto hidden sm:inline">Filtres numériques : <code>&gt;100</code> <code>&lt;=5</code> <code>!=0</code> <code>10..20</code></span>
      </div>

      <!-- Grille -->
      <div class="relative flex-1 min-h-0 border-t border-(--border-color)">
        <div ref="gridHost" class="absolute inset-0" />
        <div
          v-if="busy"
          class="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-8 text-center"
          :class="result ? 'bg-(--bg)/70' : 'bg-(--bg)'"
          role="status"
          aria-live="polite"
        >
          <i class="bi bi-arrow-repeat animate-spin text-3xl text-(--primary)" />
          <p class="text-sm text-(--text)">{{ busy }}</p>
          <div class="w-64 max-w-full h-1.5 rounded-full bg-(--bg3) overflow-hidden">
            <div v-if="progress !== null" class="h-full bg-(--primary) transition-[width] duration-200" :style="{ width: `${progress}%` }" />
            <div v-else class="dv-indeterminate h-full w-1/3 bg-(--primary)" />
          </div>
        </div>
        <div v-if="error" class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center bg-(--bg)">
          <i class="bi bi-database-exclamation text-5xl text-(--text2)" />
          <p class="text-(--text2) max-w-md">{{ error }}</p>
        </div>
        <div v-else-if="!busy && tables.length === 0 && !result" class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
          <i class="bi bi-database text-5xl text-(--text2)" />
          <p class="text-(--text2) max-w-md">
            {{ format === 'sql' ? 'Ce script ne crée aucune table. Passez en vue Texte pour le lire, ou écrivez une requête SQL.' : 'Aucune table dans ce fichier.' }}
          </p>
        </div>
      </div>

      <!-- Requête SQL -->
      <div v-if="sqlOpen" class="border-t border-(--border-color) bg-(--bg2)/40 p-3 flex flex-col gap-2">
        <textarea
          ref="sqlInput"
          v-model="sql"
          spellcheck="false"
          rows="4"
          class="w-full resize-y rounded-lg border border-(--border-color) bg-(--bg) p-3 font-mono text-sm"
          aria-label="Requête SQL"
          @keydown.enter.ctrl.prevent="runSql"
          @keydown.enter.meta.prevent="runSql"
        />
        <div class="flex flex-wrap items-center gap-3">
          <button type="button" class="primary h-9 px-4 rounded-lg gap-2 text-sm" :disabled="!!busy || !sql.trim()" @click="runSql">
            <i class="bi bi-play-fill" />Exécuter
          </button>
          <span class="text-xs" :class="sqlError ? 'text-red-500' : 'text-(--text2)'">
            {{ sqlError ?? sqlMessage ?? 'Ctrl + Entrée pour exécuter. Les requêtes portent sur une copie en mémoire : le fichier n\'est jamais modifié.' }}
          </span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
// Visionneuse de données de FileViewer : CSV, TSV, scripts SQL et bases SQLite, affichés dans une grille
// Tabulator (filtres par colonne, tri, regroupement, recherche) avec une console SQL.
//
// La base vit dans un worker (dataViewerClient.ts) : une copie en mémoire, jamais réécrite dans le fichier.
// Les valeurs sont toujours posées en textContent (aucun HTML venant du fichier n'est interprété).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import Papa from 'papaparse';
import {
  EditModule, FilterModule, FormatModule, GroupRowsModule, MoveColumnsModule, ResizeColumnsModule, ResizeTableModule, SortModule,
  Tabulator, TooltipModule,
  type CellComponent, type ColumnDefinition, type GroupArg,
} from 'tabulator-tables';
import 'tabulator-tables/dist/css/tabulator_simple.min.css';
import { DataViewerClient } from '@/services/dataViewer/dataViewerClient';
import { MAX_ROWS, type DataResult, type DataSource, type OpenProgress, type TableInfo } from '@/services/dataViewer/dataEngine';
import { matchesNumberFilter, matchesTextFilter, type CellValue, type DataFormat } from '@/services/dataViewer/dataFormats';

// EditModule : les filtres d'en-tête (headerFilter: 'input') utilisent ses éditeurs. Les cellules restent en lecture
// (aucune colonne n'a d'editor).
Tabulator.registerModule([
  EditModule, FilterModule, FormatModule, GroupRowsModule, MoveColumnsModule, ResizeColumnsModule, ResizeTableModule, SortModule, TooltipModule,
]);

const props = defineProps<{
  format: DataFormat;
  filename: string;
  /** Contenu des formats texte (csv, tsv, sql). */
  text?: string;
  /** Octets d'une base SQLite. */
  bytes?: Uint8Array | null;
}>();

type Row = Record<string, CellValue>;

const client = new DataViewerClient();
const gridHost = ref<HTMLDivElement | null>(null);
const sqlInput = ref<HTMLTextAreaElement | null>(null);
const grid = shallowRef<Tabulator | null>(null);

const tables = ref<TableInfo[]>([]);
const current = ref<string | null>(null);
const result = shallowRef<DataResult | null>(null);
const busy = ref<string | null>('Chargement du fichier…');
/** Avancement en % de l'étape en cours, ou null s'il est inconnu (barre indéterminée). */
const progress = ref<number | null>(null);
const error = ref<string | null>(null);
const skipped = ref(0);
const skippedError = ref<string | null>(null);
const search = ref('');
const groupBy = ref('');
const shownRows = ref(0);
const totalRows = computed(() => result.value?.rows.length ?? 0);
const copied = ref<'ok' | 'fail' | null>(null);
const sqlOpen = ref(false);
const sql = ref('');
const sqlError = ref<string | null>(null);
const sqlMessage = ref<string | null>(null);

const formatCount = (n: number) => n.toLocaleString('fr-FR');
const messageOf = (err: unknown) => err instanceof Error ? err.message : 'Erreur inattendue.';
const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

// ── Grille ─────────────────────────────────────────────────────────────────

const cellText = (cell: CellComponent): HTMLElement => {
  const v = cell.getValue() as CellValue;
  const span = document.createElement('span');
  if (v === null) {
    span.className = 'dv-null';
    span.textContent = 'NULL';
  } else {
    span.textContent = String(v);
  }
  return span;
};

const columnsOf = (r: DataResult): ColumnDefinition[] => r.columns.map((title, i) => {
  const numeric = r.numeric[i] ?? false;
  return {
    title,
    field: `c${i}`,
    headerTooltip: r.types[i] ? `${title} · ${r.types[i]}` : title,
    sorter: numeric ? 'number' : 'string',
    hozAlign: numeric ? 'right' : 'left',
    headerFilter: 'input',
    headerFilterPlaceholder: numeric ? '>10, 5..20' : 'contient…',
    headerFilterFunc: (filter: string, value: CellValue) => numeric ? matchesNumberFilter(filter, value) : matchesTextFilter(filter, value),
    formatter: cellText,
  };
});

const rowsOf = (r: DataResult): Row[] => r.rows.map((values) => {
  const row: Row = {};
  values.forEach((v, i) => { row[`c${i}`] = v; });
  return row;
});

// Largeur à l'ouverture : ajustée au contenu, plafonnée pour qu'une colonne de texte long n'occupe pas tout l'écran.
// Plafond initial seulement (maxInitialWidth, absent des types) : l'utilisateur peut ensuite élargir à volonté.
const COLUMN_DEFAULTS: Partial<ColumnDefinition> & { maxInitialWidth: number } = { resizable: true, maxInitialWidth: 420 };

/**
 * Si les colonnes n'occupent pas toute la largeur, l'espace libre est réparti entre elles au prorata de leur
 * largeur (la dernière absorbe l'arrondi). Plus large que la zone : rien ne change, la grille défile.
 */
const stretchColumns = () => {
  const table = grid.value;
  const host = gridHost.value;
  if (!table || !host) return;
  const holder = host.querySelector<HTMLElement>('.tabulator-tableholder');
  const available = (holder?.clientWidth ?? host.clientWidth) - 1;
  const columns = table.getColumns().filter((c) => c.isVisible());
  const widths = columns.map((c) => c.getWidth());
  const total = widths.reduce((a, b) => a + b, 0);
  if (!columns.length || total <= 0 || total >= available) return;
  const factor = available / total;
  let used = 0;
  columns.forEach((c, i) => {
    const w = i === columns.length - 1 ? available - used : Math.floor((widths[i] ?? 0) * factor);
    used += w;
    c.setWidth(w);
  });
};

let stretchFrame = 0;
const scheduleStretch = () => {
  cancelAnimationFrame(stretchFrame);
  stretchFrame = requestAnimationFrame(stretchColumns);
};
// Fenêtre agrandie ou panneau SQL ouvert : on comble de nouveau l'espace.
const hostObserver = new ResizeObserver(scheduleStretch);

const show = (r: DataResult) => {
  grid.value?.destroy();
  grid.value = null;
  result.value = r;
  search.value = '';
  groupBy.value = '';
  shownRows.value = r.rows.length;
  if (!gridHost.value) return;
  const table = new Tabulator(gridHost.value, {
    data: rowsOf(r),
    columns: columnsOf(r),
    height: '100%',
    layout: 'fitData',
    movableColumns: true,
    placeholder: r.columns.length ? 'Aucune ligne ne correspond.' : 'Aucune colonne.',
    columnDefaults: COLUMN_DEFAULTS,
  });
  table.on('dataFiltered', (_filters, rows) => { shownRows.value = rows.length; });
  table.on('tableBuilt', scheduleStretch);
  grid.value = table;
};

watch(search, (term) => {
  const t = term.trim().toLowerCase();
  const table = grid.value;
  if (!table) return;
  if (!t) table.clearFilter(false);
  else table.setFilter((data: Row) => Object.values(data).some((v) => v !== null && String(v).toLowerCase().includes(t)));
});

// setGroupBy(false) retire le regroupement (documenté, absent des types).
watch(groupBy, (field) => (grid.value?.setGroupBy as ((g: GroupArg | false) => void) | undefined)?.(field || false));

const resetView = () => {
  const table = grid.value;
  if (!table) return;
  table.clearHeaderFilter();
  table.clearFilter(false);
  table.clearSort();
  search.value = '';
  groupBy.value = '';
};

let copiedTimer: ReturnType<typeof setTimeout> | undefined;
const copyCsv = async () => {
  const table = grid.value;
  const r = result.value;
  if (!table || !r) return;
  const fields = table.getColumns().map((c) => c.getField());
  const rows = table.getData('active') as Row[];
  const csv = Papa.unparse({
    fields: fields.map((f) => r.columns[Number(f.slice(1))] ?? f),
    data: rows.map((row) => fields.map((f) => row[f] ?? '')),
  });
  try {
    await navigator.clipboard.writeText(csv);
    copied.value = 'ok';
  } catch {
    copied.value = 'fail';
  }
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { copied.value = null; }, 2000);
};

// ── Tables et requêtes ─────────────────────────────────────────────────────

const openTable = async (name: string) => {
  if (!name) return;
  busy.value = `Affichage de la table ${name}…`;
  progress.value = null;
  try {
    const r = await client.table(name);
    current.value = name;
    error.value = null;
    show(r);
  } catch (err) {
    error.value = messageOf(err);
  } finally {
    busy.value = null;
  }
};

const runSql = async () => {
  const text = sql.value.trim();
  if (!text || busy.value) return;
  busy.value = 'Exécution de la requête…';
  progress.value = null;
  sqlError.value = null;
  sqlMessage.value = null;
  const started = performance.now();
  try {
    const { result: r, changes, tables: list } = await client.query(text);
    const ms = Math.round(performance.now() - started);
    tables.value = list;
    error.value = null;
    if (r) {
      current.value = null;
      show(r);
      sqlMessage.value = `${formatCount(r.rows.length)} ligne${r.rows.length > 1 ? 's' : ''} en ${ms} ms.`;
    } else {
      sqlMessage.value = `Exécuté en ${ms} ms · ${formatCount(changes)} ligne${changes > 1 ? 's' : ''} modifiée${changes > 1 ? 's' : ''} (en mémoire seulement).`;
      busy.value = null;
      const still = current.value && list.some((t) => t.name === current.value) ? current.value : list[0]?.name;
      if (still) await openTable(still);
    }
  } catch (err) {
    sqlError.value = messageOf(err);
    // Requête interrompue : le worker a été relancé, la base est rouverte à l'appel suivant.
    if (/interrompue/.test(sqlError.value) && current.value) {
      busy.value = null;
      await openTable(current.value);
    }
  } finally {
    busy.value = null;
  }
};

const toggleSql = async () => {
  sqlOpen.value = !sqlOpen.value;
  if (!sqlOpen.value) return;
  await nextTick();
  sqlInput.value?.focus();
};

// ── Ouverture ──────────────────────────────────────────────────────────────

const sourceOf = (): DataSource | null => {
  if (props.format === 'sqlite') return props.bytes ? { format: 'sqlite', bytes: props.bytes } : null;
  return { format: props.format, text: props.text ?? '' };
};

const describe = (p: OpenProgress) => {
  switch (p.step) {
    case 'parse':
      busy.value = 'Lecture du fichier…';
      progress.value = null;
      break;
    case 'import':
      busy.value = `Import des lignes… ${formatCount(p.done)} sur ${formatCount(p.total)}`;
      progress.value = p.total ? Math.round((p.done / p.total) * 100) : null;
      break;
    case 'script':
      busy.value = p.total
        ? `Exécution du script SQL… ${formatCount(p.done)} instructions sur ${formatCount(p.total)} environ`
        : `Exécution du script SQL… ${formatCount(p.done)} instructions`;
      progress.value = p.total ? Math.min(99, Math.round((p.done / p.total) * 100)) : null;
      break;
    case 'tables':
      busy.value = 'Recensement des tables…';
      progress.value = null;
      break;
  }
};

onMounted(async () => {
  const source = sourceOf();
  if (!source) {
    busy.value = null;
    error.value = 'Le fichier n\'a pas pu être lu.';
    return;
  }
  busy.value = 'Démarrage du moteur SQLite…';
  try {
    const report = await client.open(source, props.filename, describe);
    tables.value = report.tables;
    skipped.value = report.skipped;
    skippedError.value = report.firstError ? `Première erreur : ${report.firstError}` : null;
    const first = report.tables.find((t) => t.kind === 'table') ?? report.tables[0];
    sql.value = first ? `SELECT *\nFROM ${quoteIdent(first.name)}\nLIMIT 100;` : 'SELECT sqlite_version();';
    busy.value = null;
    progress.value = null;
    if (first) await openTable(first.name);
    else if (props.format === 'sql') sqlOpen.value = true;
  } catch (err) {
    error.value = messageOf(err);
  } finally {
    busy.value = null;
  }
});

onMounted(() => { if (gridHost.value) hostObserver.observe(gridHost.value); });

onBeforeUnmount(() => {
  hostObserver.disconnect();
  cancelAnimationFrame(stretchFrame);
  clearTimeout(copiedTimer);
  grid.value?.destroy();
  grid.value = null;
  client.dispose();
});
</script>

<style>
/* Tabulator aux couleurs de Synco (variables de style.css : suit le thème clair ou sombre). */
.data-viewer .tabulator {
  background: var(--bg);
  color: var(--text);
  border: 0;
  font-size: 13px;
}
.data-viewer .tabulator .tabulator-header,
.data-viewer .tabulator .tabulator-header .tabulator-col {
  background: var(--bg2);
  color: var(--text);
  border-color: var(--border-color);
}
.data-viewer .tabulator .tabulator-header { border-bottom: 1px solid var(--border-color); }
.data-viewer .tabulator .tabulator-header .tabulator-col .tabulator-col-content { padding: 8px; }
.data-viewer .tabulator .tabulator-header .tabulator-col input {
  background: var(--bg) !important;
  color: var(--text);
  border: 1px solid var(--border-color) !important;
  border-radius: 6px;
  padding: 3px 6px !important;
  font-size: 12px;
}
.data-viewer .tabulator .tabulator-tableholder,
.data-viewer .tabulator .tabulator-tableholder .tabulator-table {
  background: var(--bg);
  color: var(--text);
}
.data-viewer .tabulator-row { background: var(--bg); border-color: var(--border-color); }
.data-viewer .tabulator-row.tabulator-row-even { background: var(--bg2); }
.data-viewer .tabulator-row .tabulator-cell {
  border-color: var(--border-color);
  padding: 5px 8px;
  font-variant-numeric: tabular-nums;
}
@media (hover: hover) {
  .data-viewer .tabulator-row.tabulator-selectable:hover { background: rgba(var(--primary-rgb), 0.08); }
}
.data-viewer .tabulator-row.tabulator-group {
  background: var(--bg3);
  border-color: var(--border-color);
  color: var(--text);
}
.data-viewer .tabulator-row.tabulator-group span { color: var(--primary); }
.data-viewer .tabulator .tabulator-placeholder .tabulator-placeholder-contents { color: var(--text2); font-size: 13px; }
.data-viewer .tabulator .tabulator-col-sorter-element .tabulator-arrow { border-bottom-color: var(--text2); }
.data-viewer .dv-indeterminate { animation: dv-slide 1.1s ease-in-out infinite; }
@keyframes dv-slide {
  from { transform: translateX(-100%); }
  to { transform: translateX(300%); }
}
@media (prefers-reduced-motion: reduce) {
  .data-viewer .dv-indeterminate { animation: none; width: 100%; opacity: 0.4; }
}
.data-viewer .dv-null { color: var(--text2); font-style: italic; }
.data-viewer .dv-table:hover { background: rgba(var(--primary-rgb), 0.06); }
.data-viewer .dv-table.active {
  background: rgba(var(--primary-rgb), 0.12);
  box-shadow: inset 3px 0 var(--primary);
  font-weight: 600;
}
.data-viewer code {
  background: var(--bg2);
  border-radius: 4px;
  padding: 0 4px;
}
</style>
