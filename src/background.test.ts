import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Command, Reply } from './job';
import type { Session } from './sessionStorage';

const origin = 'https://www.amazon.com.au';
const sender = {
    id: 'extension',
    frameId: 0,
    documentId: 'one',
    origin,
    tab: { id: 7 },
    url: origin + '/auto-deliveries',
};
const start: Command = { type: 'start', items: [{ id: 'A', name: 'Coffee' }] };
const stored: { cancellationSession?: Session } = {};
const removeOld = vi.fn().mockResolvedValue(undefined);
const write = vi.fn(async (data: typeof stored) => {
    Object.assign(stored, structuredClone(data));
});
let message: (command: Command, source: typeof sender, reply: (result: Reply) => void) => boolean;
let installed: () => void;
let closeTab: (id: number) => void;

beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    delete stored.cancellationSession;
    vi.stubGlobal('chrome', {
        runtime: {
            id: sender.id,
            onMessage: {
                addListener: (fn: typeof message) => {
                    message = fn;
                },
            },
            onInstalled: {
                addListener: (fn: typeof installed) => {
                    installed = fn;
                },
            },
        },
        tabs: {
            onRemoved: {
                addListener: (fn: typeof closeTab) => {
                    closeTab = fn;
                },
            },
        },
        storage: {
            local: { remove: removeOld },
            session: {
                get: async () => structuredClone(stored),
                set: write,
                remove: async () => {
                    delete stored.cancellationSession;
                },
            },
        },
    });
    await import('./background');
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function send(command: Command, source = sender) {
    return new Promise<Reply>((resolve) => {
        expect(message(command, source, resolve)).toBe(true);
    });
}

it('clears version 1 keys on update instead of consuming them', () => {
    installed();
    expect(removeOld).toHaveBeenCalledWith(['oneClickCancelQueue', 'oneClickCancelSubmitted']);
    expect(write).not.toHaveBeenCalled();
});

it('serializes simultaneous starts and releases only the owning tab’s job', async () => {
    const second = { ...sender, documentId: 'two', tab: { id: 11 } };
    const [first, other] = await Promise.all([send(start), send(start, second)]);
    expect(first).toMatchObject({ job: { phase: 'opening' } });
    expect(other).toEqual({ error: 'busy' });
    expect(write).toHaveBeenCalledTimes(1);
    closeTab(11);
    expect(await send(start, second)).toEqual({ error: 'busy' });
    closeTab(7);
    expect(await send(start, second)).toMatchObject({ job: { phase: 'opening' } });
    expect(stored.cancellationSession?.tabId).toBe(11);
});

it('rejects a subframe, a mismatched origin or a foreign extension', async () => {
    for (const patch of [{ frameId: 1 }, { origin: 'https://example.com' }, { id: 'another' }]) {
        expect(await send(start, { ...sender, ...patch })).toEqual({ error: 'expired' });
    }
    expect(write).not.toHaveBeenCalled();
});

it('never authorizes submission on a failed write and recovers on the next command', async () => {
    const initial = await send(start);
    if (!('job' in initial) || !initial.job) throw new Error('Expected active job');
    const token = initial.job.token;
    vi.useFakeTimers();
    for (let i = 0; i < 3; i++) write.mockRejectedValueOnce(new Error('storage full'));
    const failed = send({ type: 'submit', token, id: 'A' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await failed).toEqual({ error: 'storage' });
    expect(stored.cancellationSession?.job.phase).toBe('opening');
    expect(await send({ type: 'pause', token, problem: 'storage' })).toMatchObject({
        job: { phase: 'paused', uncertain: false },
    });
});
