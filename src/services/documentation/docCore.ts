/**
 * Logique pure de la documentation embarquée (sans import.meta.glob) : manifest, frontmatter, ancres, résolution
 * des identifiants donnés par un LLM, recherche. Testée par docCore.test.ts ; branchée sur les fichiers de `doc/`
 * par DocumentationService.ts.
 *
 * `doc/` est produit par scripts/fetch-docs.mjs à partir d'une release de synco_docs (docs.lock). L'archive
 * contient `manifest.json`, généré par synco_docs/scripts/pack.mjs.
 */

export type DocSection = 'guide' | 'securite';

export interface DocHeading {
    level: number;
    text: string;
    anchor: string;
}

/** Chapitre tel que décrit par manifest.json (champs absents d'un ancien manifest : valeurs vides). */
export interface DocChapter {
    id: string;
    title: string;
    description: string;
    group: string;
    order: number;
    module: string;
    audience: string[];
    keywords: string[];
    headings: DocHeading[];
}

export interface DocManifest {
    version: string;
    chapters: DocChapter[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * Lit manifest.json de façon tolérante : un champ manquant ou mal typé prend une valeur vide plutôt que de faire
 * échouer tout l'index. Retourne null si ce n'est pas un manifest (aucune liste de chapitres).
 */
export function parseManifest(raw: unknown): DocManifest | null {
    if (!raw || typeof raw !== 'object') return null;
    const m = raw as Record<string, unknown>;
    if (!Array.isArray(m.chapters)) return null;
    const chapters: DocChapter[] = [];
    for (const c of m.chapters as Record<string, unknown>[]) {
        const id = str(c?.id);
        if (!id) continue;
        chapters.push({
            id,
            title: str(c.title) || humanizeId(id),
            description: str(c.description),
            group: str(c.group),
            order: typeof c.order === 'number' ? c.order : 0,
            module: str(c.module),
            audience: strList(c.audience),
            keywords: strList(c.keywords),
            headings: Array.isArray(c.headings)
                ? (c.headings as Record<string, unknown>[])
                      .filter((h) => typeof h?.level === 'number' && typeof h?.anchor === 'string')
                      .map((h) => ({ level: h.level as number, text: str(h.text), anchor: h.anchor as string }))
                : [],
        });
    }
    return { version: str(m.version) || 'inconnue', chapters };
}

/** `securite/05-fichiers-et-stockage` -> `Fichiers et stockage` (repli quand le manifest ne connaît pas l'id). */
export function humanizeId(id: string): string {
    const base = id.split('/').pop() || id;
    const withoutIndex = base.replace(/^\d+-/, '');
    const spaced = withoutIndex.replace(/-/g, ' ');
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function sectionOf(id: string): DocSection {
    return id.startsWith('securite/') ? 'securite' : 'guide';
}

/** Chapitre minimal pour un fichier absent du manifest (ancienne archive, copie locale sans manifest). */
export function fallbackChapter(id: string): DocChapter {
    return { id, title: humanizeId(id), description: '', group: '', order: 0, module: '', audience: [], keywords: [], headings: [] };
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** Retire l'en-tête YAML d'un chapitre (sinon il s'afficherait en texte et encombrerait le contexte de l'IA). */
export function stripFrontmatter(text: string): string {
    const m = FRONTMATTER.exec(text);
    return m ? text.slice(m[0].length).replace(/^\s*\n/, '') : text;
}

// Image Markdown à chemin relatif (`![…](./captures/x-light.webp)`) : une capture du site de doc, absente de l'archive.
const SITE_IMAGE = String.raw`!\[[^\]\n]*\]\((?![a-z][a-z0-9+.-]*:)[^)\s]+(?:[ \t]+"[^"\n]*")?\)`;
const SITE_IMAGE_LINE = new RegExp(String.raw`^[ \t]*(?:${SITE_IMAGE}[ \t]*)+(?:\r?\n|$)`, 'gim');
const SITE_IMAGE_INLINE = new RegExp(SITE_IMAGE, 'gi');

/**
 * Retire les captures du site de doc : elles ne sont pas dans l'archive embarquée (l'aperçu les afficherait cassées)
 * et l'IA ne les lit pas. Les images à URL absolue restent.
 */
export function stripSiteImages(text: string): string {
    return text.replace(SITE_IMAGE_LINE, '').replace(SITE_IMAGE_INLINE, '');
}

/** Corps d'un chapitre tel que l'app l'affiche et que l'IA le lit : sans en-tête YAML ni captures du site. */
export function docBody(text: string): string {
    return stripSiteImages(stripFrontmatter(text));
}

// Copie du slugify de VitePress 1.6.4, celui de synco_docs/scripts/lib/markdown.mjs : les ancres du manifest, du
// site et de l'app doivent être identiques pour qu'un `id#ancre` marche partout.
const rControl = /[\u0000-\u001f]/g;
const rSpecial = /[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g;
const rCombining = /[\u0300-\u036f]/g;
export const slugify = (s: string): string =>
    s
        .normalize('NFKD')
        .replace(rCombining, '')
        .replace(rControl, '')
        .replace(rSpecial, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/^(\d)/, '_$1')
        .toLowerCase();

/** Texte d'un titre Markdown sans balisage (même règle que synco_docs : texte et code en ligne). */
export function headingText(inline: string): string {
    const codes: string[] = [];
    let s = inline.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_m, _t, code: string) => {
        codes.push(code.replace(/^ (.*) $/, '$1'));
        return `\u0000${codes.length - 1}\u0000`;
    });
    s = s
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/<\/?[A-Za-z][^>]*>/g, '')
        .replace(/(\*\*|__)(.+?)\1/g, '$2')
        .replace(/(\*|_)(.+?)\1/g, '$2')
        .replace(/\\([!-/:-@[-`{-~])/g, '$1')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"');
    return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[Number(i)] ?? '').trim();
}

/** Titres d'un contenu Markdown (hors blocs de code), avec leur ancre et leur ligne (0-based). */
export function extractHeadings(body: string): (DocHeading & { line: number })[] {
    const seen = new Set<string>();
    const out: (DocHeading & { line: number })[] = [];
    let fence: string | null = null;
    body.split('\n').forEach((line, i) => {
        const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
        if (f) {
            if (!fence) fence = f[1]!;
            else if (f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null;
            return;
        }
        if (fence) return;
        const m = /^\s{0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
        if (!m) return;
        let raw = m[2]!;
        let explicit: string | null = null;
        const attr = /\s*\{#([^}\s]+)\}\s*$/.exec(raw);
        if (attr) {
            explicit = attr[1]!;
            raw = raw.slice(0, attr.index);
        }
        const text = headingText(raw);
        const base = explicit ?? slugify(text);
        let anchor = base;
        for (let n = 1; seen.has(anchor); n++) anchor = `${base}-${n}`;
        seen.add(anchor);
        out.push({ level: m[1]!.length, text, anchor, line: i });
    });
    return out;
}

export function deaccent(s: string): string {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Section d'un chapitre : du titre visé jusqu'au titre suivant de niveau inférieur ou égal (exclu).
 * L'ancre est tolérante (l'IA peut donner le titre au lieu de l'ancre, avec ou sans `#`).
 */
export function extractSection(body: string, anchor: string): { anchor: string; title: string; content: string } | null {
    const headings = extractHeadings(body);
    const wanted = anchor.replace(/^#/, '').trim();
    if (!wanted) return null;
    const idx =
        [
            (h: DocHeading) => h.anchor === wanted,
            (h: DocHeading) => h.anchor === slugify(wanted),
            (h: DocHeading) => deaccent(h.text) === deaccent(wanted),
        ]
            .map((pred) => headings.findIndex(pred))
            .find((i) => i !== -1) ?? -1;
    if (idx === -1) return null;
    const h = headings[idx]!;
    const lines = body.split('\n');
    const next = headings.slice(idx + 1).find((x) => x.level <= h.level);
    return { anchor: h.anchor, title: h.text, content: lines.slice(h.line, next ? next.line : lines.length).join('\n').trimEnd() };
}

/** `01-prise-en-main/organisations#quitter` -> { id, anchor }. */
export function splitDocRef(ref: string): { id: string; anchor: string } {
    const i = ref.indexOf('#');
    return i === -1 ? { id: ref, anchor: '' } : { id: ref.slice(0, i), anchor: ref.slice(i + 1).trim() };
}

/**
 * Résolution tolérante d'un identifiant fourni par un LLM : un modèle rend volontiers `organisations.md`,
 * `doc/01-prise-en-main/organisations` ou juste `organisations`. Échouer sur ces variantes ferait boucler le modèle
 * sur un outil qui « ne marche pas » alors que le chapitre existe.
 */
export function resolveDocId(requested: string, ids: string[]): string | null {
    const cleaned = requested
        .trim()
        .replace(/\.md$/i, '')
        .replace(/^\.?\/?((doc|docs)\/)?/i, '')
        .replace(/^\/+/, '');

    if (ids.includes(cleaned)) return cleaned;

    const lower = cleaned.toLowerCase();
    const exactCase = ids.find((id) => id.toLowerCase() === lower);
    if (exactCase) return exactCase;

    // Suffixe : `05-fichiers-et-stockage` -> `securite/05-fichiers-et-stockage`, seulement si non ambigu.
    const suffix = ids.filter((id) => id.toLowerCase().endsWith('/' + lower));
    if (suffix.length === 1) return suffix[0]!;

    const partial = ids.filter((id) => id.toLowerCase().includes(lower));
    if (partial.length === 1) return partial[0]!;

    return null;
}

// Mots trop fréquents pour être discriminants dans une requête en français
// ("comment supprimer mon compte" -> ne garder que "supprimer"/"compte").
const STOPWORDS = new Set([
    'le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'ou', 'mon', 'ma', 'mes',
    'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'notre', 'nos', 'votre', 'vos', 'leur', 'leurs',
    'ce', 'cet', 'cette', 'ces', 'comment', 'pourquoi', 'quand', 'est', 'sont', 'etre',
    'pour', 'avec', 'sur', 'dans', 'que', 'qui', 'quoi', 'au', 'aux', 'ne', 'pas', 'plus',
    'il', 'elle', 'je', 'tu', 'nous', 'vous', 'ils', 'elles', 'on', 'se', 'en', 'par',
    'comme', 'si', 'donc', 'mais', 'car', 'tout', 'tous', 'toute', 'toutes', 'faire',
]);

/** Termes significatifs d'une requête : déaccentués, dédupliqués, mots-outils et mots d'1-2 lettres exclus. */
export function tokenize(query: string): string[] {
    const words = deaccent(query)
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
    return [...new Set(words)];
}

export interface DocSearchHit {
    docId: string;
    title: string;
    /** Titre de section le plus proche au-dessus de l'extrait, pour situer le passage. */
    heading: string;
    /** Ancre de cette section : `read_documentation` accepte `docId#ancre` pour ne lire qu'elle. */
    anchor: string;
    excerpt: string;
    occurrences: number;
}

const EXCERPT_RADIUS = 320;
const MAX_HITS_PER_DOC = 2;
// Une correspondance dans le titre du chapitre, un titre de section ou un mot-clé du frontmatter dit bien plus sur
// le sujet qu'une occurrence en passant dans le texte.
const WEIGHT_TITLE = 6;
const WEIGHT_KEYWORD = 4;
const WEIGHT_HEADING = 3;

/**
 * Recherche plein texte. Classement :
 *  1. couverture : nombre de termes distincts trouvés (texte, titres ou mots-clés) ; seuls les chapitres à la
 *     meilleure couverture sont gardés ;
 *  2. score des métadonnées : termes présents dans le titre, les mots-clés, les titres de sections ;
 *  3. nombre d'occurrences dans le texte.
 */
export function searchDocs(
    query: string,
    docs: Array<{ chapter: DocChapter; content: string }>,
    maxResults = 6,
): DocSearchHit[] {
    const tokens = tokenize(query);
    if (tokens.length === 0) return [];

    const matches = docs
        .map(({ chapter, content }) => {
            const haystack = deaccent(content);
            const headings = chapter.headings.length ? chapter.headings : extractHeadings(content);
            const title = deaccent(chapter.title);
            const keywords = deaccent(chapter.keywords.join(' | '));
            const headingTexts = deaccent(headings.filter((h) => h.level > 1).map((h) => h.text).join(' | '));
            const positions = new Map<string, number[]>();
            const covered = new Set<string>();
            let metaScore = 0;
            for (const token of tokens) {
                const found: number[] = [];
                for (let at = haystack.indexOf(token); at !== -1; at = haystack.indexOf(token, at + token.length)) found.push(at);
                if (found.length) positions.set(token, found);
                const inTitle = title.includes(token);
                const inKeywords = keywords.includes(token);
                const inHeadings = headingTexts.includes(token);
                if (inTitle) metaScore += WEIGHT_TITLE;
                if (inKeywords) metaScore += WEIGHT_KEYWORD;
                if (inHeadings) metaScore += WEIGHT_HEADING;
                if (found.length || inTitle || inKeywords || inHeadings) covered.add(token);
            }
            const occurrences = [...positions.values()].reduce((n, p) => n + p.length, 0);
            return { chapter, content, positions, coverage: covered.size, metaScore, occurrences };
        })
        .filter((m) => m.coverage > 0);

    if (matches.length === 0) return [];
    const best = Math.max(...matches.map((m) => m.coverage));
    const ranked = matches
        .filter((m) => m.coverage === best)
        .sort((a, b) => b.metaScore - a.metaScore || b.occurrences - a.occurrences);

    const hits: DocSearchHit[] = [];
    for (const { chapter, content, positions, occurrences } of ranked) {
        const headings = extractHeadings(content);
        const lineStarts: number[] = [0];
        for (let i = 0; i < content.length; i++) if (content[i] === '\n') lineStarts.push(i + 1);
        const headingAt = (at: number) => {
            let line = 0;
            while (line + 1 < lineStarts.length && lineStarts[line + 1]! <= at) line++;
            const h = [...headings].reverse().find((x) => x.line <= line);
            return h ?? null;
        };

        const used: Array<[number, number]> = [];
        let found = 0;
        // Mots les plus rares d'abord : un extrait centré sur le terme le moins fréquent est plus informatif.
        const ordered = [...positions.entries()].sort((a, b) => a[1].length - b[1].length);
        for (const [, list] of ordered) {
            for (const at of list) {
                if (found >= MAX_HITS_PER_DOC) break;
                if (used.some(([s, e]) => at >= s && at <= e)) continue;
                const start = Math.max(0, at - EXCERPT_RADIUS);
                const end = Math.min(content.length, at + EXCERPT_RADIUS);
                used.push([start, end]);
                const h = headingAt(at);
                hits.push({
                    docId: chapter.id,
                    title: chapter.title,
                    heading: h?.text ?? chapter.title,
                    anchor: h && h.level > 1 ? h.anchor : '',
                    excerpt: (start > 0 ? '…' : '') + content.slice(start, end).trim() + (end < content.length ? '…' : ''),
                    occurrences,
                });
                found++;
            }
            if (found >= MAX_HITS_PER_DOC) break;
        }
        // Trouvé seulement par les métadonnées (titre, mots-clés) : on renvoie le début du chapitre.
        if (found === 0) {
            hits.push({
                docId: chapter.id,
                title: chapter.title,
                heading: chapter.title,
                anchor: '',
                excerpt: content.slice(0, EXCERPT_RADIUS * 2).trim() + (content.length > EXCERPT_RADIUS * 2 ? '…' : ''),
                occurrences,
            });
        }
    }
    return hits.slice(0, maxResults);
}
