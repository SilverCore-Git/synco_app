import { planClientTool } from '@/services/aiRuntime/planKinds';
import type { SubtaskView } from '@/services/aiRuntime/conversation/subagentFrames';

export type ToolStepStatus = 'pending' | 'executing' | 'done' | 'rejected' | 'error';

export interface ToolStep {
    toolCallId: string;
    name: string;
    args?: any;
    status: ToolStepStatus;
    category?: 'server' | 'client';
    mutating?: boolean;
    interactive?: boolean;
    result?: any;
    /** Message assistant qui porte l'appel (identifiant stocké), pour rattacher un artefact (13 §6.2). */
    messageId?: string;
    /** Sous-tâche portée par un appel `spawn_subagent` (15 §2.7) : état et flux en direct, texte brut. */
    subtask?: SubtaskView;
}

/** Statuts de point affichables par TimelineGutter — ceux des tools, plus 'text'/'thinking' pour les segments sans ToolStep. */
export type TimelineDotStatus = ToolStepStatus | 'text' | 'thinking';

export type TurnPart =
    | { type: 'text'; text: string }
    | { type: 'tool'; tool: ToolStep }
    /** Raisonnement du modèle avant sa réponse — affiché replié, façon "Réflexion (Xs)". */
    | { type: 'thinking'; text: string; durationMs?: number }
    /** Plan d'action proposé par l'agent (`propose_actions`, 12) : rendu par la carte de plan, jamais comme un outil. */
    | { type: 'plan'; toolCallId: string }
    /** Fichier envoyé par l'agent (`send_file`, 13) : référence seulement, jamais de contenu dans le fil. */
    | { type: 'artifact'; messageId: string; toolCallId: string; artifactId: string };

/** Libellés/icônes français par tool — utilisés par ToolStepItem pour l'affichage replié. */
export const TOOL_LABELS: Record<string, { label: string; icon: string }> = {
    create_space: { label: 'Création d\'un espace', icon: 'bi-folder-plus' },
    create_task: { label: "Création d'une tâche", icon: 'bi-check2-square' },
    update_task: { label: "Modification d'une tâche", icon: 'bi-pencil-square' },
    complete_task: { label: 'Tâche marquée terminée', icon: 'bi-check2-circle' },
    delete_task: { label: "Suppression d'une tâche", icon: 'bi-trash' },
    update_space: { label: "Modification d'un espace", icon: 'bi-pencil-square' },
    create_thread: { label: 'Création de salon(s)', icon: 'bi-hash' },
    search_messages: { label: 'Recherche dans les messages', icon: 'bi-search' },
    list_documentation: { label: 'Liste des chapitres de documentation', icon: 'bi-journals' },
    read_documentation: { label: 'Consultation de la documentation', icon: 'bi-book' },
    search_documentation: { label: 'Recherche dans la documentation', icon: 'bi-journal-text' },
    read_tasks: { label: 'Lecture des tâches', icon: 'bi-list-check' },
    get_task: { label: "Lecture d'une tâche", icon: 'bi-card-checklist' },
    list_spaces: { label: 'Liste des espaces', icon: 'bi-grid-3x3-gap' },
    list_threads: { label: 'Liste des salons', icon: 'bi-collection' },
    list_members: { label: "Liste des membres", icon: 'bi-people' },
    create_file: { label: "Création d'un fichier", icon: 'bi-file-earmark-plus' },
    create_folder: { label: "Création d'un dossier", icon: 'bi-folder-plus' },
    request_image_upload: { label: "Sélection d'une image", icon: 'bi-image' },
    ask_question: { label: 'Question à l\'utilisateur', icon: 'bi-question-circle' },
    create_email_report: { label: "Création d'un rapport e-mail", icon: 'bi-envelope-paper' },
    list_email_reports: { label: 'Liste des rapports e-mail', icon: 'bi-envelope-paper' },
    update_steps: { label: 'Mise à jour des étapes', icon: 'bi-list-check' },
    spawn_subagent: { label: 'Sous-tâche', icon: 'bi-diagram-2' },
    request_model_access: { label: 'Accord pour une sous-tâche', icon: 'bi-box-arrow-up-right' },
    propose_memory: { label: 'Proposition de souvenir', icon: 'bi-journal-bookmark' },
    web_search: { label: 'Recherche sur internet', icon: 'bi-globe2' },
    web_fetch: { label: 'Lecture d’une page web', icon: 'bi-file-earmark-text' },
};

export function toolLabel(name: string) {
    const declared = planClientTool(name);
    return TOOL_LABELS[name] || (declared ? { label: declared.label, icon: declared.icon } : { label: name, icon: 'bi-wrench-adjustable-circle' });
}
