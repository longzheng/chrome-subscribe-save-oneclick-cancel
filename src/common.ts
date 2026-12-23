import { CancellationError, WAIT_MS, type Problem } from './job';

export function visible(node: HTMLElement) {
    if (!node.isConnected || node.closest('[hidden], [aria-hidden="true"], .aok-hidden, .a-hidden')) return false;
    if (typeof node.checkVisibility === 'function') return node.checkVisibility({ checkVisibilityCSS: true });
    return node.style.display !== 'none' && node.style.visibility !== 'hidden';
}

export function usable(node: HTMLElement) {
    return visible(node) && !node.matches(':disabled, [aria-disabled="true"]') && !node.closest('[inert]');
}

export function readId(url: URL) {
    const ids = url.searchParams.getAll('subscriptionId');
    if (ids.length > 1 || ids[0]?.trim() === '') throw new CancellationError('wrongItem');
    return ids[0] ?? null;
}

export function localUrl(href: string) {
    let url: URL;
    try {
        url = new URL(href, document.baseURI);
    } catch {
        throw new CancellationError('wrongItem');
    }
    if (url.origin !== location.origin || url.username || url.password) throw new CancellationError('wrongItem');
    return url;
}

function normalize(text: string) {
    return text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

// Only allow a prefix match for a visibly truncated title.
function truncated(short: string, full: string) {
    const prefix = short.slice(0, -3).trimEnd();
    return short.endsWith('...') && prefix.length >= 8 && full.startsWith(prefix);
}

export function sameProduct(a: string, b: string) {
    const left = normalize(a);
    const right = normalize(b);
    return left === right || truncated(left, right) || truncated(right, left);
}

// Each wait owns its observer and timer. A late dialog must never inherit a prior attempt.
export function waitFor<T>(
    read: () => T | null,
    signal: AbortSignal,
    problem: Problem = 'timeout',
    timeout = WAIT_MS,
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const observer = new MutationObserver(check);
        const timer = window.setTimeout(() => fail(new CancellationError(problem)), timeout);
        function cleanup() {
            observer.disconnect();
            window.clearTimeout(timer);
            signal.removeEventListener('abort', aborted);
        }
        function fail(reason: unknown) {
            cleanup();
            reject(reason);
        }
        function aborted() {
            fail(signal.reason);
        }
        function check() {
            try {
                signal.throwIfAborted();
                const value = read();
                if (value !== null) {
                    cleanup();
                    resolve(value);
                }
            } catch (error) {
                fail(error);
            }
        }

        signal.addEventListener('abort', aborted, { once: true });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        check();
    });
}

export function productName(node: HTMLElement) {
    const title = node.querySelector<HTMLElement>(
        '[data-testid*="product-title"], [data-testid*="subscription-title"], .subscription-product-title, .subscription-title, .product-title, .subscription-product-name, h3, h4',
    );
    const name =
        node.dataset['productTitle'] ||
        title?.textContent?.trim() ||
        node.querySelector<HTMLImageElement>('img[alt]')?.alt.trim() ||
        Array.from(node.childNodes).find((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
            ?.textContent;
    return (name ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
}
