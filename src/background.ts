import type { Message, Reply } from './job';
import { marketplaces } from './marketplaces';
import { retryFnAsync } from './retry';
import { transition, type Session } from './sessionStorage';

const KEY = 'cancellationSession';
let pending = Promise.resolve();

// Serialize read/modify/write even if two tabs send a message during the same storage read.
function serialize<T>(action: () => Promise<T>) {
    const result = pending.then(action);
    pending = result.then(
        () => undefined,
        () => undefined,
    );
    return result;
}

async function read(): Promise<Session | null> {
    const data = await retryFnAsync(() => chrome.storage.session.get<{ [KEY]?: Session }>(KEY));
    return data[KEY] ?? null;
}

// A change to Amazon's visible greeting is an extra reason to stop. Never save the greeting
// or use it to authorize a cancellation. The tag is different for every new batch.
async function accountTag(token: string, label: string) {
    const bytes = new TextEncoder().encode(token + label);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).join('.');
}

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<Reply> {
    const tabId = sender.tab?.id;
    const documentId = sender.documentId;
    if (
        sender.id !== chrome.runtime.id ||
        sender.frameId !== 0 ||
        tabId === undefined ||
        !documentId ||
        !sender.url ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active')
    ) {
        return { error: 'expired' };
    }
    const url = new URL(sender.url);
    if (!marketplaces.includes(url.origin) || sender.origin !== url.origin) return { error: 'expired' };
    const previous = await read();
    const next = transition(previous, { tabId, documentId, url }, message, Date.now());
    if (next === 'ignore') return { job: null };
    if (next === 'expired' || next === 'busy') return { error: next };
    if (next) {
        const expected = previous?.job.token === next.job.token ? previous.accountTag : undefined;
        const observed = message.accountLabel ? await accountTag(next.job.token, message.accountLabel) : undefined;
        if (expected && observed && expected !== observed) {
            await retryFnAsync(() => chrome.storage.session.remove(KEY));
            return { error: 'accountChanged' };
        }
        next.accountTag = expected ?? observed;
        await retryFnAsync(() => chrome.storage.session.set({ [KEY]: next }));
    } else if (previous) await retryFnAsync(() => chrome.storage.session.remove(KEY));
    return { job: next?.job ?? null };
}

chrome.runtime.onMessage.addListener((message: Message, sender, respond: (reply: Reply) => void) => {
    void serialize(() => handle(message, sender)).then(respond, () => respond({ error: 'storage' }));
    return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
    void serialize(async () => {
        if ((await read())?.tabId === tabId) await retryFnAsync(() => chrome.storage.session.remove(KEY));
    }).catch(() => console.warn('Could not clear the closed tab’s cancellation progress.'));
});

chrome.runtime.onInstalled.addListener(() => {
    // Version 1 saved an unowned, persistent queue. Never import it into a new session.
    void retryFnAsync(() => chrome.storage.local.remove(['oneClickCancelQueue', 'oneClickCancelSubmitted'])).catch(() =>
        console.warn('Could not remove the unused version 1 queue.'),
    );
});
