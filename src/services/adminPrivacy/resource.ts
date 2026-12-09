/**
 * Chargement réactif minimal (liste simple ou paginée par curseur). Tout vit dans l'état du composant : quitter
 * la section le détruit, rien n'est mis en cache ni gardé sur l'appareil (PC166 §4.4).
 */
import { ref, shallowRef, type Ref, type ShallowRef } from 'vue';
import { errorMessage } from './messages';

export interface Resource<T> {
    data: ShallowRef<T | null>;
    loading: Ref<boolean>;
    error: Ref<string | null>;
    load: () => Promise<void>;
}

export function useResource<T>(fetcher: () => Promise<T>): Resource<T> {
    const data = shallowRef<T | null>(null);
    const loading = ref(false);
    const error = ref<string | null>(null);
    let seq = 0;
    const load = async () => {
        const mine = ++seq;
        loading.value = true;
        error.value = null;
        try {
            const result = await fetcher();
            if (mine === seq) data.value = result;
        } catch (e) {
            if (mine === seq) { data.value = null; error.value = errorMessage(e); }
        } finally {
            if (mine === seq) loading.value = false;
        }
    };
    return { data, loading, error, load };
}

export interface PageLike<I> { nextCursor: string | null; items?: I[] }

export interface Paged<P> {
    pages: ShallowRef<P[]>;
    loading: Ref<boolean>;
    more: Ref<boolean>;
    error: Ref<string | null>;
    hasNext: () => boolean;
    reload: () => Promise<void>;
    next: () => Promise<void>;
}

export function usePaged<P extends { nextCursor: string | null }>(fetchPage: (cursor: string | undefined) => Promise<P>): Paged<P> {
    const pages = shallowRef<P[]>([]);
    const loading = ref(false);
    const more = ref(false);
    const error = ref<string | null>(null);
    let seq = 0;
    const run = async (cursor: string | undefined, append: boolean) => {
        const mine = ++seq;
        (append ? more : loading).value = true;
        error.value = null;
        try {
            const page = await fetchPage(cursor);
            if (mine === seq) pages.value = append ? [...pages.value, page] : [page];
        } catch (e) {
            if (mine === seq) error.value = errorMessage(e);
        } finally {
            if (mine === seq) { loading.value = false; more.value = false; }
        }
    };
    const hasNext = () => (pages.value[pages.value.length - 1]?.nextCursor ?? null) !== null;
    return {
        pages, loading, more, error, hasNext,
        reload: () => run(undefined, false),
        next: async () => { const last = pages.value[pages.value.length - 1]; if (last?.nextCursor) await run(last.nextCursor, true); },
    };
}
