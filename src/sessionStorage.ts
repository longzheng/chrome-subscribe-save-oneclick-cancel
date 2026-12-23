import { current, deliveryDestination, HANDOFF_MS, LIST_PATH, type Command, type Job, type Subscription } from './job';

export interface Page {
    tabId: number;
    documentId: string;
    url: URL;
}

export interface Session {
    tabId: number;
    documentId: string;
    origin: string;
    expiresAt: number;
    destination?: string;
    accountTag?: string;
    job: Job;
}

export type Decision = Session | null | 'busy' | 'expired' | 'ignore';

function validSelection(items: Subscription[]) {
    return (
        items.length > 0 &&
        new Set(items.map(({ id }) => id)).size === items.length &&
        items.every(({ id, name }) => id.trim() && name.trim())
    );
}

// One job at a time. Only its owner may see it, and only the current document may change it.
export function transition(session: Session | null, page: Page, command: Command, now: number): Decision {
    const { tabId, documentId, url } = page;
    const { origin } = url;
    const active = session && session.expiresAt > now ? session : null;
    const owner = active?.tabId === tabId && active.origin === origin;

    function save(job: Job, destination?: string): Session {
        const lifetime = ['delivery', 'returning', 'submitted', 'done'].includes(job.phase) ? HANDOFF_MS : 15 * 60_000;
        return { tabId, documentId, origin, expiresAt: now + lifetime, destination, job };
    }

    if (command.type === 'visit') {
        if (!active) return null;
        if (!owner) return 'ignore';
        const { job } = active;
        if (active.documentId === documentId && command.fresh) return 'ignore';

        // A handoff can be claimed once, by a fresh navigation to the exact requested destination.
        if (job.phase === 'delivery') {
            return command.fresh &&
                !url.searchParams.has('oneClickCancelDelivery') &&
                active.destination === deliveryDestination(url.href, origin)
                ? save({ ...job, phase: 'preparing' })
                : null;
        }
        if (job.phase === 'preparing') return null;
        if (job.phase === 'returning' && command.fresh && url.pathname === LIST_PATH && !url.search) {
            return save({ ...job, phase: 'opening' });
        }
        if (
            job.phase === 'submitted' &&
            command.fresh &&
            (url.searchParams.get('snsActionCompleted') === 'cancelSubscription' ||
                (!url.searchParams.has('snsActionCompleted') && command.landingAlert))
        ) {
            // The new document must still prove that this specific cancellation succeeded.
            return { ...active, documentId };
        }
        if (job.phase === 'done' || job.phase === 'paused') return { ...active, documentId };
        return save({ ...job, phase: 'paused', uncertain: job.phase === 'submitted', problem: 'interrupted' });
    }

    if (command.type === 'prepare' || (command.type === 'start' && !command.token)) {
        if (active && active.job.phase !== 'done') return 'busy';
        const token = crypto.randomUUID();
        if (command.type === 'prepare') {
            if (command.destination && deliveryDestination(command.destination, origin) !== command.destination)
                return 'expired';
            return save(
                { token, phase: command.destination ? 'delivery' : 'preparing', items: [] },
                command.destination,
            );
        }
        if (!validSelection(command.items)) return 'expired';
        return save({ token, phase: 'opening', items: command.items.map((item) => ({ ...item, result: 'waiting' })) });
    }

    if (!active || !owner || active.documentId !== documentId || command.token !== active.job.token) return 'expired';
    const { job } = active;
    const item = current(job);
    if (command.type === 'clear') return null;
    if (command.type === 'view' && ['opening', 'submitted', 'returning'].includes(job.phase)) {
        // Changing panel size cannot extend an attempt or advance a subscription.
        return { ...active, job: { ...job, compact: command.compact } };
    }
    if (command.type === 'start' && job.phase === 'preparing' && validSelection(command.items)) {
        return save({
            token: job.token,
            phase: 'opening',
            items: command.items.map((entry) => ({ ...entry, result: 'waiting' })),
        });
    }
    if (!item) return 'expired';
    if (command.type === 'submit' && job.phase === 'opening' && item.id === command.id) {
        return save({ ...job, phase: 'submitted' });
    }
    if (command.type === 'pause' && (job.phase === 'opening' || job.phase === 'submitted')) {
        return save({ ...job, phase: 'paused', problem: command.problem, uncertain: job.phase === 'submitted' });
    }
    if (command.type === 'retry' && job.phase === 'paused') {
        return save({ token: job.token, phase: 'returning', items: job.items });
    }
    if (
        (command.type === 'confirm' && job.phase === 'submitted' && item.id === command.id) ||
        (command.type === 'skip' && job.phase === 'paused')
    ) {
        const result = command.type === 'confirm' ? 'confirmed' : job.uncertain ? 'unverified' : 'skipped';
        const items = job.items.map((entry) => (entry === item ? ({ ...entry, result } as const) : entry));
        return save({
            token: job.token,
            items,
            compact: job.compact,
            phase: items.some((entry) => entry.result === 'waiting') ? 'returning' : 'done',
        });
    }
    return 'expired';
}
