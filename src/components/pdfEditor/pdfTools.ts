/**
 * Outils de l'éditeur PDF (EmbedPDF) : identifiants des outils intégrés du plugin d'annotations,
 * libellés, icônes et couleurs proposées. Seuls des types d'EmbedPDF : testable seul.
 */
import type { AnnotationToolInput } from '@embedpdf/vue/annotation';

export type PdfToolId =
  | 'pointer'
  | 'free-text'
  | 'stamp'
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'ink'
  | 'square'
  | 'note';

export interface PdfTool {
  id: PdfToolId;
  label: string;
  icon: string;
  /** Champ de couleur de l'annotation que l'outil crée, ou null s'il n'en a pas (image, sélection). */
  colorField: 'color' | 'fontColor' | null;
}

export const PDF_TOOLS: readonly PdfTool[] = [
  { id: 'pointer', label: 'Sélectionner', icon: 'bi-cursor', colorField: null },
  { id: 'free-text', label: 'Texte', icon: 'bi-fonts', colorField: 'fontColor' },
  { id: 'stamp', label: 'Image', icon: 'bi-image', colorField: null },
  { id: 'highlight', label: 'Surligner', icon: 'bi-highlighter', colorField: 'color' },
  { id: 'underline', label: 'Souligner', icon: 'bi-type-underline', colorField: 'color' },
  { id: 'strikeout', label: 'Barrer', icon: 'bi-type-strikethrough', colorField: 'color' },
  { id: 'ink', label: 'Dessiner', icon: 'bi-pencil', colorField: 'color' },
  { id: 'square', label: 'Rectangle', icon: 'bi-square', colorField: 'color' },
  { id: 'note', label: 'Note', icon: 'bi-sticky', colorField: 'color' },
];

export interface PdfColor { value: string; label: string }

/** Couleurs proposées : celles d'un surligneur, plus le noir pour le texte et le trait. */
export const PDF_COLORS: readonly PdfColor[] = [
  { value: '#ffd43b', label: 'Jaune' },
  { value: '#69db7c', label: 'Vert' },
  { value: '#4dabf7', label: 'Bleu' },
  { value: '#ff6b6b', label: 'Rouge' },
  { value: '#1e1e1e', label: 'Noir' },
];

/**
 * Réglages des outils : couleurs de départ lisibles sur une page blanche ; une zone de texte, une image
 * ou une note se pose une fois, puis l'outil revient à la sélection (on la déplace ou on l'écrit).
 */
const ONCE = { afterCreate: { tool: 'default' as const } };
export const PDF_TOOL_DEFAULTS: readonly AnnotationToolInput[] = [
  { id: 'highlight', defaults: { color: '#ffd43b' } },
  { id: 'underline', defaults: { color: '#4dabf7' } },
  { id: 'strikeout', defaults: { color: '#ff6b6b' } },
  { id: 'ink', defaults: { color: '#1e1e1e', strokeWidth: 2 } },
  { id: 'square', defaults: { color: '#ff6b6b', strokeWidth: 2 } },
  // Une zone de texte sans bordure : le texte suffit.
  { id: 'free-text', defaults: { fontColor: '#1e1e1e', fontSize: 14, strokeWidth: 0 }, ...ONCE },
  { id: 'note', defaults: { color: '#ffd43b' }, ...ONCE },
  { id: 'stamp', ...ONCE },
];

export const toolById = (id: string | null | undefined): PdfTool | undefined => PDF_TOOLS.find((t) => t.id === id);

/**
 * Droits donnés au moteur pour un lecteur sans droit d'écriture : lire, chercher, sélectionner et
 * copier le texte, voir les annotations, imprimer et télécharger. Rien qui modifie le document.
 */
export const READ_ONLY_SCOPE: readonly string[] = [
  'doc.open',
  'doc.render',
  'doc.render.thumbnail',
  'doc.text.select',
  'doc.text.copy',
  'doc.text.search',
  'doc.annotate.read',
  'doc.forms.read',
  'doc.download',
  'doc.print',
  'doc.print.high',
];

/**
 * Lecteur dans une session en direct : il reçoit les modifications des autres (`sync.apply` exige de pouvoir
 * modifier et importer), mais ses propres écritures restent refusées : toutes les actions sur les
 * annotations sont limitées à un groupe auquel personne n'appartient.
 */
export const READ_ONLY_SYNC_SCOPE: readonly string[] = [
  ...READ_ONLY_SCOPE,
  'doc.annotate.modify',
  'doc.annotate.import',
  'annotations:*:group=synco-none',
];

/**
 * Lecture seule, sauf signer une zone : PDF verrouillé par une demande de signature (on ne
 * l'annote plus, mais un membre peut encore signer sa propre zone).
 */
export const SIGN_ONLY_SYNC_SCOPE: readonly string[] = [
  ...READ_ONLY_SYNC_SCOPE,
  'doc.sign',
  'doc.sign.certify',
];

/** Paliers du zoom affiché : « 125 % ». */
export const formatZoom = (level: number): string => `${Math.round(level * 100)} %`;

/** Numéro de page saisi (« 3 », « 3 / 12 ») → index de page, ou null s'il est hors du document. */
export const parsePageInput = (raw: string, pageCount: number): number | null => {
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n < 1 || n > pageCount) return null;
  return n - 1;
};
