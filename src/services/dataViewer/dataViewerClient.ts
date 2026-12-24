// Côté interface de la visionneuse de données : parle au worker SQLite (workers/dataViewer.worker.ts).
// Chaque appel a un délai ; au-delà, le worker est arrêté (une requête SQL ne s'interrompt pas autrement) et la
// base est rouverte depuis la source au prochain appel.
import type { DataWorkerRequest, DataWorkerResponse } from '@/workers/dataViewer.worker';
import type { DataResult, DataSource, OpenReport, QueryResult } from './dataEngine';

interface Results { open: OpenReport; table: DataResult; query: QueryResult }
type Op = keyof Results;
type Payload<K extends Op> = Omit<Extract<DataWorkerRequest, { op: K }>, 'id' | 'op'>;

const TIMEOUT_MS: Record<Op, number> = { open: 120_000, table: 60_000, query: 20_000 };

/** Erreur à afficher telle quelle. */
export class DataViewerClientError extends Error {}

interface Pending {
    resolve: (value: Results[Op]) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

export class DataViewerClient {
    private worker: Worker | null = null;
    private seq = 0;
    private readonly pending = new Map<number, Pending>();
    private source: DataSource | null = null;
    private filename = '';
    private opened = false;

    /** Ouvre la source ; la garde pour rouvrir la base après l'arrêt d'une requête trop longue. */
    async open(source: DataSource, filename: string): Promise<OpenReport> {
        this.source = source;
        this.filename = filename;
        const report = await this.call('open', { source: copyOf(source), filename });
        this.opened = true;
        return report;
    }

    async table(name: string): Promise<DataResult> {
        await this.ensureOpen();
        return this.call('table', { name });
    }

    async query(sql: string): Promise<QueryResult> {
        await this.ensureOpen();
        return this.call('query', { sql });
    }

    dispose(): void {
        this.stop(new DataViewerClientError('Visionneuse fermée.'));
        this.source = null;
    }

    private async ensureOpen(): Promise<void> {
        if (this.opened) return;
        if (!this.source) throw new DataViewerClientError('Aucune base ouverte.');
        await this.open(this.source, this.filename);
    }

    private spawn(): Worker {
        const worker = new Worker(new URL('../../workers/dataViewer.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<DataWorkerResponse>) => {
            const res = event.data;
            const p = this.pending.get(res.id);
            if (!p) return;
            this.pending.delete(res.id);
            clearTimeout(p.timer);
            if (res.ok) p.resolve(res.value);
            else p.reject(new DataViewerClientError(res.error));
        };
        worker.onerror = (event) => {
            event.preventDefault();
            this.stop(new DataViewerClientError('Le moteur SQLite s\'est arrêté.'));
        };
        return worker;
    }

    private call<K extends Op>(op: K, payload: Payload<K>): Promise<Results[K]> {
        this.worker ??= this.spawn();
        const worker = this.worker;
        const id = ++this.seq;
        return new Promise<Results[K]>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.stop(new DataViewerClientError(op === 'query'
                    ? `Requête interrompue au bout de ${TIMEOUT_MS.query / 1000} s. La base a été rechargée.`
                    : 'Le fichier est trop long à ouvrir.'));
            }, TIMEOUT_MS[op]);
            this.pending.set(id, { resolve: resolve as (value: Results[Op]) => void, reject, timer });
            // Payload<K> correspond à la variante K de DataWorkerRequest ; TypeScript ne le relie pas seul.
            const request = { id, op, ...payload } as unknown as DataWorkerRequest;
            const transfer = request.op === 'open' && request.source.format === 'sqlite' ? [request.source.bytes.buffer] : [];
            worker.postMessage(request, transfer);
        });
    }

    /** Arrête le worker et rejette tout ce qui attendait ; la base sera rouverte au prochain appel. */
    private stop(reason: Error): void {
        this.worker?.terminate();
        this.worker = null;
        this.opened = false;
        for (const p of this.pending.values()) {
            clearTimeout(p.timer);
            p.reject(reason);
        }
        this.pending.clear();
    }
}

/** Copie des octets transférée au worker : l'original reste utilisable pour rouvrir la base. */
function copyOf(source: DataSource): DataSource {
    return source.format === 'sqlite' ? { format: 'sqlite', bytes: source.bytes.slice() } : source;
}
