import { visible, waitFor } from './common';
import { closeDialog, openDialog, type Dialog } from './editSubscription';
import { CancellationError, deliveryDestination, type Subscription } from './job';
import { checkCard, DETAIL, snapshot, TILE, type Card } from './subscriptionCard';

export function destination(hub: HTMLElement) {
    const handler = hub.closest<HTMLElement>('[data-mix-operations="cardClickHandler"]');
    const href =
        handler?.dataset['manageurl'] ?? hub.querySelector<HTMLAnchorElement>('a[href*="deliveryDate="]')?.href;
    if (!href) return null;
    try {
        return deliveryDestination(new URL(href, location.href).href, location.origin);
    } catch {
        return null;
    }
}

export async function loadedDelivery(signal: AbortSignal) {
    const list = await waitFor(
        () => {
            const lists = Array.from(document.querySelectorAll<HTMLElement>(DETAIL)).filter(visible);
            if (lists.length > 1) throw new CancellationError('changed');
            const scope = lists[0];
            return scope?.querySelector(TILE) && document.querySelector('[data-testid="smx-render-complete-card"]')
                ? scope
                : null;
        },
        signal,
        'missing',
    );
    const cards = snapshot(list);
    if (!cards.length) throw new CancellationError('missing');
    return cards;
}

// Detail tiles may expose the subscription ID only in the edit dialog. Discover the full
// selection before submitting any form. An ambiguous tile or failed close stops the batch.
export async function discover(cards: Card[], signal: AbortSignal, progress: (count: number) => void) {
    const items: Subscription[] = [];
    let active: Dialog | undefined;
    for (const [index, card] of cards.entries()) {
        progress(index);
        const dialog = await openDialog(card, signal);
        if (items.some((item) => item.id === dialog.id)) throw new CancellationError('wrongItem');
        items.push({ id: dialog.id, name: card.name || `Subscription ${index + 1}` });
        if (index === cards.length - 1) {
            active = dialog;
        } else {
            closeDialog(dialog);
            await waitFor(() => (!visible(dialog.content) ? true : null), signal);
        }
    }
    if (!active) throw new CancellationError('missing');
    cards.forEach(checkCard);
    // Keep the final, verified dialog open. Avoid reopening it during Amazon's close animation.
    const last = items.pop();
    if (!last) throw new CancellationError('missing');
    return { items: [last, ...items], dialog: active };
}
