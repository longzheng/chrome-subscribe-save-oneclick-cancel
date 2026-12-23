import { sameProduct, visible, waitFor } from './common';
import { CancellationError, type Subscription } from './job';

const SUCCESS = '#page-level-success-alert.a-alert-success';
const ERROR = '#page-level-error-alert, .a-alert-error, .a-alert-danger';

// ID-less AJAX responses need an explicit statement that a subscription was cancelled.
// Keep these narrow. Unsupported wording must pause rather than accept a generic green alert.
const confirmation = [
    /^(?:cancellation confirmed[!.\s]*)?(?:(?:you(?:['’]ve| have)?\s+)?(?:successfully )?cancell?ed (?:your |the )?subscription\b|(?:your |the )?subscription (?:has been |was )?(?:successfully )?cancell?ed\b)/i,
    /(?:spar-?abo|abonnement) (?:wurde |ist )?(?:erfolgreich )?(?:gekündigt|storniert)/i,
    /(?:abonnement|livraison récurrente) (?:a été |est )?(?:annulé|résilié)|(?:annulé|résilié) votre abonnement/i,
    /(?:abbonamento|iscrizione) (?:è stat[oa] )?(?:annullat[oa]|cancellat[oa])/i,
    /suscripción (?:ha sido |fue )?cancelada|cancelado (?:tu |la )?suscripción/i,
    /定期(?:おトク便|購入).{0,48}(?:キャンセル|解除)しました/,
];

export function hasLandingAlert() {
    return Boolean(document.querySelector(SUCCESS));
}

export function matchesConfirmation(alert: HTMLElement, item: Subscription, requireIdentity = false) {
    const ids = [alert, ...alert.querySelectorAll<HTMLElement>('[data-subscription-id]')]
        .map((node) => node.dataset['subscriptionId'])
        .filter(Boolean);
    if (ids.some((id) => id !== item.id)) throw new CancellationError('wrongItem');
    const text = (alert.innerText || alert.textContent || '').replace(/\s+/g, ' ').trim();
    if (/\b(?:not|never|couldn't|haven't|hasn't) (?:been )?cancell?ed\b|\bsubscription to\s*$/i.test(text))
        return false;
    const statedTitle = text.match(/\bcancell?ed (?:your |the )?subscription to (.+)$/i)?.[1];
    const product =
        alert.querySelector('.a-alert-content strong')?.textContent?.replace(/\s+/g, ' ').trim() ||
        alert.dataset['productTitle'] ||
        statedTitle;
    const knownName = Boolean(product && item.name && !/^subscription \d+$/i.test(item.name));
    if (knownName && product && !sameProduct(product, item.name)) {
        // Amazon AU puts the sentence's full stop inside <strong>. Try the intact
        // name first, then allow one extra stop only at the end of this sentence.
        if (product !== statedTitle || !product.endsWith('.') || !sameProduct(product.slice(0, -1), item.name))
            throw new CancellationError('wrongItem');
    }
    if (requireIdentity && !ids.length && !knownName) return false;
    const action = alert.dataset['action'];
    if (action && action !== 'cancelSubscription') return false;
    if (ids.length && action === 'cancelSubscription') return true;
    // "Cancellation confirmed" alone can also refer to a regular order.
    if (/^cancell?ation confirmed\b/i.test(text) && (ids.length || knownName)) return true;
    return confirmation.some((pattern) => pattern.test(text));
}

function signature(element: HTMLElement) {
    return JSON.stringify([
        element.textContent?.replace(/\s+/g, ' ').trim(),
        element.dataset['action'],
        element.dataset['subscriptionId'],
        element.dataset['productTitle'],
        ...Array.from(
            element.querySelectorAll<HTMLElement>('[data-subscription-id]'),
            (child) => child.dataset['subscriptionId'],
        ),
    ]);
}

export function beforeSubmission() {
    // A rerender can clone a previous confirmation into a new element.
    const successes = new Set(
        Array.from(document.querySelectorAll<HTMLElement>(SUCCESS)).filter(visible).map(signature),
    );
    const errors = new Map(
        Array.from(document.querySelectorAll<HTMLElement>(ERROR))
            .filter(visible)
            .map((node) => [node, node.textContent]),
    );
    return { successes, errors };
}

export function waitForConfirmation(
    item: Subscription,
    signal: AbortSignal,
    previous?: ReturnType<typeof beforeSubmission>,
) {
    // Only a pending attempt in this tab and marketplace can enter this function.
    let requireIdentity = false;
    if (!previous) {
        const params = new URLSearchParams(location.search);
        const ids = params.getAll('subscriptionId');
        const actions = params.getAll('snsActionCompleted');
        if (actions.length > 1 || (actions.length && actions[0] !== 'cancelSubscription'))
            throw new CancellationError('unclear');
        if (ids.length && (ids.length !== 1 || ids[0] !== item.id)) throw new CancellationError('wrongItem');
        if (actions.length && ids.length === 1) {
            if (Array.from(document.querySelectorAll<HTMLElement>(ERROR)).some(visible))
                throw new CancellationError('rejected');
            const alert = document.querySelector<HTMLElement>(SUCCESS);
            if (alert && visible(alert) && !matchesConfirmation(alert, item)) throw new CancellationError('unclear');
            return Promise.resolve(true);
        }
        requireIdentity = !actions.length;
    }
    return waitFor(
        () => {
            const changed = (node: HTMLElement) => visible(node) && previous?.errors.get(node) !== node.textContent;
            if (Array.from(document.querySelectorAll<HTMLElement>(ERROR)).some(changed))
                throw new CancellationError('rejected');
            const alerts = Array.from(document.querySelectorAll<HTMLElement>(SUCCESS)).filter(
                (node) => visible(node) && !previous?.successes.has(signature(node)),
            );
            if (alerts.length > 1) throw new CancellationError('unclear');
            const alert = alerts[0];
            if (!alert) return null;
            if (matchesConfirmation(alert, item, requireIdentity)) return true;
            return null;
        },
        signal,
        'unclear',
        15_000,
    );
}
