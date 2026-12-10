// Avancement « étape 3/7 » par conversation, pour la ligne du dock (15 §1.4). Calculé côté appareil depuis la liste
// d'étapes déjà déchiffrée de la conversation ouverte : l'API n'en connaît ni le texte ni le nombre.
import { ref } from 'vue';
import { progressOf, type Step, type StepsProgress } from '@/services/agent/steps';

const byId = ref<Record<string, StepsProgress>>({});

/** Mémorise l'avancement d'une conversation (liste vide : on l'oublie). */
export function recordSteps(sessionId: string, steps: readonly Step[]): void {
    if (steps.length === 0) {
        if (sessionId in byId.value) { const { [sessionId]: _gone, ...rest } = byId.value; byId.value = rest; }
        return;
    }
    const p = progressOf(steps);
    const old = byId.value[sessionId];
    if (!old || old.done !== p.done || old.total !== p.total) byId.value = { ...byId.value, [sessionId]: p };
}

export const stepsProgressOf = (sessionId: string | undefined | null): StepsProgress | undefined =>
    sessionId ? byId.value[sessionId] : undefined;
