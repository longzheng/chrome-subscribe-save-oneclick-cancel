export const LIST_PATH = '/auto-deliveries/subscriptionList';
export const HANDOFF_MS = 60_000;
export const WAIT_MS = 10_000;

export interface Subscription {
    id: string;
    name: string;
}

export interface Item extends Subscription {
    result: 'waiting' | 'confirmed' | 'skipped' | 'unverified';
}

export type Problem =
    | 'accountChanged'
    | 'changed'
    | 'wrongItem'
    | 'missing'
    | 'timeout'
    | 'interrupted'
    | 'rejected'
    | 'unclear'
    | 'storage'
    | 'expired'
    | 'busy';

export class CancellationError extends Error {
    constructor(readonly reason: Problem) {
        super(reason);
        this.name = 'CancellationError';
    }
}

export interface Job {
    token: string;
    phase: 'delivery' | 'preparing' | 'opening' | 'submitted' | 'returning' | 'paused' | 'done';
    items: Item[];
    problem?: Problem;
    uncertain?: boolean;
    compact?: boolean;
}

export function current(job: Job) {
    return job.items.find((item) => item.result === 'waiting');
}

export type Command =
    | { type: 'visit'; fresh: boolean; landingAlert?: boolean }
    | { type: 'prepare'; destination?: string }
    | { type: 'start'; items: Subscription[]; token?: string }
    | { type: 'submit' | 'confirm'; token: string; id: string }
    | { type: 'pause'; token: string; problem: Problem }
    | { type: 'view'; token: string; compact: boolean }
    | { type: 'retry' | 'skip' | 'clear'; token: string };

export type Message = Command & { accountLabel?: string };
export type Reply = { job: Job | null } | { error: 'expired' | 'busy' | 'storage' | 'accountChanged' };

// Only navigate to a specific delivery on this storefront. Retired v1 flags never grant permission.
export function deliveryDestination(href: string, origin: string) {
    try {
        const url = new URL(href, origin);
        if (url.origin !== origin || url.username || url.password) return null;
        if (!['deliveryDate', 'deliveryId', 'shipmentId'].some((key) => url.searchParams.get(key))) return null;
        url.searchParams.delete('oneClickCancelDelivery');
        url.hash = '';
        return url.href;
    } catch {
        return null;
    }
}
