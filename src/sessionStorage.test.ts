import { describe, expect, it } from 'vitest';
import { current, deliveryDestination, HANDOFF_MS, LIST_PATH, type Command } from './job';
import { transition, type Decision, type Page, type Session } from './sessionStorage';

const origin = 'https://www.amazon.com.au';
const home: Page = { tabId: 7, documentId: 'one', url: new URL(LIST_PATH, origin) };
const other: Page = { ...home, tabId: 12, documentId: 'other' };
const next: Page = { ...home, documentId: 'two' };
const destination = origin + '/auto-deliveries/manage?deliveryDate=2026-12-20';
const detail: Page = { ...next, url: new URL(destination) };
const visit: Command = { type: 'visit', fresh: true };
const items = [
    { id: 'A', name: 'Coffee' },
    { id: 'B', name: 'Tea' },
];
const start: Command = { type: 'start', items };
const timestamp = 1000;

function session(value: Decision): Session {
    if (!value || typeof value === 'string') throw new Error('Expected an owned job');
    return value;
}

function begin() {
    return session(transition(null, home, start, timestamp));
}

function submit() {
    const first = begin();
    return session(transition(first, home, { type: 'submit', token: first.job.token, id: 'A' }, timestamp));
}

describe('a delivery handoff', () => {
    const job = session(transition(null, home, { type: 'prepare', destination }, timestamp));

    it('only reserves a review on the same tab and exact destination, once', () => {
        expect(transition(job, { ...detail, tabId: 8 }, visit, timestamp)).toBe('ignore');
        expect(
            transition(job, { ...detail, url: new URL(destination.replace('.com.au', '.ca')) }, visit, timestamp),
        ).toBe('ignore');
        expect(transition(job, { ...detail, url: new URL(destination + '1') }, visit, timestamp)).toBeNull();
        const claimed = session(transition(job, detail, visit, timestamp + HANDOFF_MS - 1));
        expect(claimed.job.phase).toBe('preparing');
        expect(claimed.destination).toBeUndefined();
        expect(transition(claimed, { ...detail, documentId: 'three' }, visit, timestamp + HANDOFF_MS)).toBeNull();
    });

    it('rejects stale, historic and expired destinations', () => {
        expect(transition(job, detail, { type: 'visit', fresh: false }, timestamp)).toBeNull();
        expect(transition(job, detail, visit, timestamp + HANDOFF_MS)).toBeNull();
        expect(
            transition(
                job,
                { ...detail, url: new URL(destination + '&oneClickCancelDelivery=true') },
                visit,
                timestamp,
            ),
        ).toBeNull();
        expect(transition(null, detail, visit, timestamp)).toBeNull();
    });

    it('requires a local delivery reference and strips old flags and fragments', () => {
        expect(deliveryDestination('https://www.amazon.de/?deliveryDate=123', origin)).toBeNull();
        expect(deliveryDestination('/auto-deliveries', origin)).toBeNull();
        expect(deliveryDestination(destination + '&oneClickCancelDelivery=true#details', origin)).toBe(destination);
    });
});

describe('one active subscription per session', () => {
    it('does not merge new or duplicated selections', () => {
        const first = begin();
        expect(transition(first, home, start, timestamp)).toBe('busy');
        expect(transition(first, other, start, timestamp)).toBe('busy');
        expect(transition(first, other, visit, timestamp)).toBe('ignore');
        expect(transition(null, home, { type: 'start', items: [] }, timestamp)).toBe('expired');
        expect(transition(null, home, { type: 'start', items: items.concat(items) }, timestamp)).toBe('expired');
    });

    it('requires a current tab, document, token, item and phase before advancing', () => {
        const first = begin();
        const token = first.job.token;
        const send: Command = { type: 'submit', id: 'A', token };
        const confirm: Command = { type: 'confirm', id: 'A', token };
        expect(transition(first, home, confirm, timestamp)).toBe('expired');
        expect(transition(first, home, { ...send, id: 'B' }, timestamp)).toBe('expired');
        const pending = session(transition(first, home, send, timestamp));
        expect(transition(pending, home, send, timestamp)).toBe('expired');
        expect(transition(pending, other, confirm, timestamp)).toBe('expired');
        expect(transition(pending, next, confirm, timestamp)).toBe('expired');
        expect(transition(pending, home, { ...confirm, token: 'older' }, timestamp)).toBe('expired');
        expect(transition(pending, home, { ...confirm, id: 'B' }, timestamp)).toBe('expired');
        const saved = session(transition(pending, home, confirm, timestamp));
        expect(saved.job.phase).toBe('returning');
        expect(current(saved.job)?.id).toBe('B');
        expect(transition(saved, home, confirm, timestamp)).toBe('expired');
        expect(session(transition(saved, next, visit, timestamp)).job.phase).toBe('opening');
        expect(session(transition(saved, detail, visit, timestamp)).job.phase).toBe('paused');
        expect(session(transition(saved, next, { type: 'visit', fresh: false }, timestamp)).job.phase).toBe('paused');
    });

    it('keeps a pending attempt on a fresh redirect without repeating it', () => {
        const pending = submit();
        const redirect = { ...next, url: new URL('/?snsActionCompleted=cancelSubscription&subscriptionId=A', origin) };
        const arrived = session(transition(pending, redirect, visit, timestamp));
        expect(arrived.job.phase).toBe('submitted');
        expect(arrived.expiresAt).toBe(pending.expiresAt);
        expect(transition(arrived, home, { type: 'confirm', token: arrived.job.token, id: 'A' }, timestamp)).toBe(
            'expired',
        );
    });

    it('keeps a pause until the owner explicitly retries, skips or stops', () => {
        const pending = submit();
        const token = pending.job.token;
        const paused = session(transition(pending, next, { type: 'visit', fresh: false }, timestamp));
        expect(paused.job).toMatchObject({ phase: 'paused', uncertain: true, problem: 'interrupted' });
        const retried = session(transition(paused, next, { type: 'retry', token }, timestamp));
        expect(retried.job.phase).toBe('returning');
        expect(current(retried.job)?.id).toBe('A');
        const skipped = session(transition(paused, next, { type: 'skip', token }, timestamp));
        expect(skipped.job.items[0]?.result).toBe('unverified');
        expect(current(skipped.job)?.id).toBe('B');
        expect(transition(paused, next, { type: 'clear', token }, timestamp)).toBeNull();
        expect(transition(paused, next, { type: 'retry', token }, paused.expiresAt)).toBe('expired');
    });
});
