/**
 * Accès à la documentation embarquée de Synco (dossier `doc/`), pour les outils de Synco AI.
 *
 * `doc/` n'est pas versionné ici : scripts/fetch-docs.mjs l'installe avant `vite` et `vite build` depuis une release
 * de synco_docs, figée par docs.lock. L'archive contient `manifest.json` (titres, descriptions, groupes, titres de
 * sections, mots-clés de chaque chapitre) : c'est l'index servi à l'IA, sans charger les chapitres.
 *
 * Le glob des chapitres est volontairement PARESSEUX (pas de `eager: true`) : Vite produit un chunk par fichier .md,
 * chargé seulement quand l'IA lit ce chapitre. Avec `eager`, les ~165 Ko de markdown partiraient dans le bundle
 * principal. Le manifest, lui, est petit et importé d'emblée.
 */
import {
    type DocChapter,
    type DocManifest,
    type DocSearchHit,
    type DocSection,
    extractHeadings,
    extractSection,
    fallbackChapter,
    parseManifest,
    resolveDocId,
    searchDocs,
    sectionOf,
    splitDocRef,
    stripFrontmatter,
} from './documentation/docCore';

export type { DocSearchHit, DocSection } from './documentation/docCore';

// `doc/_meta/` (plan, conventions) n'est pas dans l'archive ; l'exclusion couvre une ancienne copie locale.
const docModules = import.meta.glob(['../../doc/**/*.md', '!../../doc/_meta/**'], {
    query: '?raw',
    import: 'default',
}) as Record<string, () => Promise<string>>;

// Aucun fichier (ancienne archive, copie locale sans manifest) : le glob est vide, pas d'erreur de build.
const manifestModules = import.meta.glob('../../doc/manifest.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const manifest: DocManifest | null = parseManifest(Object.values(manifestModules)[0]);

/** Version de la doc embarquée (doc/.version), injectée par vite.config.ts. */
export const DOCS_VERSION: string = typeof __SYNCO_DOCS_VERSION__ === 'string' ? __SYNCO_DOCS_VERSION__ : 'inconnue';

function pathToId(path: string): string {
    return path.replace(/^.*\/doc\//, '').replace(/\.md$/, '');
}

const ids = Object.keys(docModules).map(pathToId);
const chapterById = new Map<string, DocChapter>((manifest?.chapters ?? []).map((c) => [c.id, c]));

function chapterOf(id: string): DocChapter {
    return chapterById.get(id) ?? fallbackChapter(id);
}

export interface DocEntry {
    /** Chemin relatif à `doc/`, sans extension — ex : `01-prise-en-main/organisations`. */
    id: string;
    title: string;
    /** Description du chapitre (frontmatter `description`). */
    summary: string;
    section: DocSection;
    group: string;
    module: string;
    audience: string[];
    /** Sections de niveau 2 : titre et ancre (`read_documentation` accepte `id#ancre`). */
    sections: { title: string; anchor: string }[];
    order: number;
}

/** Catalogue complet : ordre du manifest (dossier puis `order`), sinon par id ; le guide avant la sécurité. */
export function listDocumentation(): DocEntry[] {
    const position = new Map((manifest?.chapters ?? []).map((c, i) => [c.id, i]));
    return ids
        .map((id) => {
            const c = chapterOf(id);
            return {
                id,
                title: c.title,
                summary: c.description,
                section: sectionOf(id),
                group: c.group,
                module: c.module,
                audience: c.audience,
                sections: c.headings.filter((h) => h.level === 2).map((h) => ({ title: h.text, anchor: h.anchor })),
                order: c.order,
            };
        })
        .sort((a, b) => {
            if (a.section !== b.section) return a.section === 'guide' ? -1 : 1;
            const pa = position.get(a.id) ?? Number.MAX_SAFE_INTEGER;
            const pb = position.get(b.id) ?? Number.MAX_SAFE_INTEGER;
            return pa - pb || a.id.localeCompare(b.id);
        });
}

function loaderFor(id: string): (() => Promise<string>) | null {
    const path = Object.keys(docModules).find((p) => pathToId(p) === id);
    return path ? docModules[path]! : null;
}

async function loadContent(id: string): Promise<string | null> {
    const loader = loaderFor(id);
    return loader ? stripFrontmatter(await loader()) : null;
}

export interface ReadDocResult {
    id: string;
    title: string;
    section: DocSection;
    /** Contenu Markdown sans frontmatter : le chapitre entier, ou la seule section demandée. */
    content: string;
    /** Ancre de la section renvoyée ('' = chapitre entier). */
    anchor: string;
    /** Ancre demandée mais introuvable : le chapitre entier est renvoyé. */
    anchorNotFound?: string;
}

/**
 * Charge un chapitre, ou une seule de ses sections avec `id#ancre` (jusqu'au titre suivant de même niveau).
 * Lève si l'identifiant est introuvable ou ambigu.
 */
export async function readDocumentation(docRef: string): Promise<ReadDocResult> {
    const { id: rawId, anchor } = splitDocRef(docRef);
    const id = resolveDocId(rawId, ids);

    if (!id) {
        const known = listDocumentation()
            .map((d) => `- ${d.id} : ${d.title}`)
            .join('\n');
        throw new Error(`Chapitre de documentation introuvable : "${docRef}".\nIdentifiants valides :\n${known}`);
    }

    const content = await loadContent(id);
    if (content === null) throw new Error(`Chapitre de documentation illisible : "${id}".`);
    const chapter = chapterOf(id);
    const base = { id, title: chapter.title, section: sectionOf(id) };

    if (anchor) {
        const part = extractSection(content, anchor);
        if (part) return { ...base, content: part.content, anchor: part.anchor };
        return { ...base, content, anchor: '', anchorNotFound: anchor };
    }
    return { ...base, content, anchor: '' };
}

/**
 * Recherche plein texte dans toute la documentation. Charge tous les chapitres (action explicite de l'IA, pas un
 * coût au démarrage) et renvoie des extraits bornés plutôt que les documents entiers. Les correspondances dans les
 * titres et les mots-clés du manifest passent devant (cf. searchDocs).
 */
export async function searchDocumentation(query: string, maxResults = 6): Promise<DocSearchHit[]> {
    const docs: Array<{ chapter: DocChapter; content: string }> = [];
    for (const id of ids) {
        const content = await loadContent(id);
        if (content !== null) docs.push({ chapter: chapterOf(id), content });
    }
    return searchDocs(query, docs, maxResults);
}

/** Noms des outils de documentation exposés à Synco AI. */
export const DOCUMENTATION_TOOL_NAMES = [
    'list_documentation',
    'read_documentation',
    'search_documentation',
] as const;

export function isDocumentationTool(name: string): boolean {
    return (DOCUMENTATION_TOOL_NAMES as readonly string[]).includes(name);
}

/** Index renvoyé à l'IA : clés en français, comme le reste des résultats d'outils. */
function chaptersForAi() {
    return listDocumentation().map((d) => ({
        id: d.id,
        titre: d.title,
        description: d.summary,
        group: d.group,
        module: d.module,
        audience: d.audience,
        sections: d.sections.map((s) => ({ titre: s.title, ancre: s.anchor })),
    }));
}

/**
 * Exécute un des trois outils de documentation et renvoie un résultat prêt à être injecté dans la conversation.
 * Partagé par les deux boucles d'agent (client pour local/custom, serveur pour passerelle/OpenAI/Mistral/Gemini).
 */
export async function runDocumentationTool(name: string, args: any = {}): Promise<any> {
    if (name === 'list_documentation') {
        return {
            versionDoc: DOCS_VERSION,
            chapitres: chaptersForAi(),
            note: "Repère TOUS les chapitres dont le titre, la description ou une section recoupe la question (souvent plus d'un). Lis-les avec 'read_documentation' : 'docId' = 'id' pour le chapitre entier, ou 'id#ancre' pour une seule section. N'utilise 'search_documentation' qu'en complément, si aucun titre ne correspond clairement.",
        };
    }

    if (name === 'read_documentation') {
        const docId = typeof args?.docId === 'string' ? args.docId.trim() : '';

        // Sans identifiant, on renvoie l'index plutôt que la documentation entière (~165 Ko, qui saturerait le
        // contexte d'un modèle local).
        if (!docId) {
            return {
                versionDoc: DOCS_VERSION,
                chapitres: chaptersForAi(),
                note: "Aucun chapitre demandé. Repère dans cette liste les chapitres ou sections pertinents et rappelle 'read_documentation' avec 'docId' ('id' ou 'id#ancre'), ou utilise 'search_documentation' si aucun titre ne correspond clairement.",
            };
        }

        const doc = await readDocumentation(docId);
        const result: Record<string, unknown> = {
            versionDoc: DOCS_VERSION,
            id: doc.id,
            titre: doc.title,
            section: doc.section,
            contenu: doc.content,
        };
        if (doc.anchor) result.ancre = doc.anchor;
        if (doc.anchorNotFound) {
            result.note = `Section « ${doc.anchorNotFound} » introuvable : chapitre entier renvoyé. Ancres valides : ${extractHeadings(doc.content)
                .filter((h) => h.level === 2)
                .map((h) => h.anchor)
                .join(', ')}.`;
        }
        return result;
    }

    if (name === 'search_documentation') {
        const query = typeof args?.query === 'string' ? args.query.trim() : '';
        if (!query) throw new Error("Le paramètre 'query' est requis pour search_documentation.");

        const hits = await searchDocumentation(query);
        if (hits.length === 0) {
            return {
                versionDoc: DOCS_VERSION,
                query,
                resultats: [],
                note: "Aucun extrait trouvé. Liste les chapitres avec 'list_documentation' et choisis-en un par son titre plutôt que de reformuler indéfiniment la recherche.",
            };
        }

        return {
            versionDoc: DOCS_VERSION,
            query,
            resultats: hits,
            note: "Ces extraits sont tronqués et limités en nombre : une fois un chapitre identifié, lis-le avec 'read_documentation' ('docId', ou 'docId#anchor' pour la seule section de l'extrait) avant de répondre.",
        };
    }

    throw new Error(`Outil de documentation inconnu : ${name}`);
}
