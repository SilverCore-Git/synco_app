import { ref, watch, type Ref } from 'vue';
import { getAverageColor } from '@/assets/utils/getAverageColor';

/** Couleur moyenne d'un logo (image data:), calculée une fois par logo pour toute la session. */
const cache = new Map<string, Promise<string>>();
const averageOf = (logo: string): Promise<string> => {
    let p = cache.get(logo);
    if (!p) { p = getAverageColor(logo); cache.set(logo, p); }
    return p;
};

/**
 * Couleur de chaque espace, comme dans la SpaceBar (SpaceBarBTN) : la couleur moyenne de son logo quand c'est une
 * image ; rien (absent de la table) pour une icône ou des initiales, qui gardent la couleur par défaut de l'app.
 */
export default function useSpaceColors(spaces: Ref<ReadonlyArray<{ id: string; logo?: string | null }>>) {
    const colors = ref<Record<string, string>>({});
    let generation = 0;
    watch(spaces, async (list) => {
        const mine = ++generation;
        const entries = await Promise.all(list
            .filter(s => !!s.logo && s.logo.includes('data:'))
            .map(async s => [s.id, await averageOf(s.logo!)] as const));
        if (mine === generation) colors.value = Object.fromEntries(entries);
    }, { immediate: true });
    return colors;
}
