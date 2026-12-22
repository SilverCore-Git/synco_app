/** Minuscules sans accents, pour comparer une saisie de recherche (« Éte » trouve « été »). */
export const fold = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
