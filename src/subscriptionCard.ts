import { localUrl, productName, readId, sameProduct, usable, visible } from './common';
import { CancellationError, type Subscription } from './job';

export const TILE = '[data-testid="desktop-subscription-tile"]';
export const DETAIL = '[data-testid="desktop-delivery-list"]';
export const DELIVERY = '#mydContainer .delivery-card';
export const HUB = '.hub-delivery-card';
export const GRID = '#subscriptionsDesktopGridLayout';
export const LEGACY = '#mysContainer';
export const CARD = '.subscription-card, [data-mix-operations="editSubscriptionModalHandler"][data-edit-url], ' + TILE;
export const INJECTED = '[data-oneclick-control]';

export interface Card {
    element: HTMLElement;
    scope: HTMLElement;
    trigger: HTMLElement;
    id: string | null;
    name: string;
}

export function inactive() {
    return new URLSearchParams(location.search).get('listFilter') === 'inactive';
}

function detailTrigger(tile: HTMLElement) {
    const buttons = Array.from(tile.querySelectorAll<HTMLButtonElement>(`button:not(${INJECTED})`)).filter(usable);
    const edits = buttons.filter((button) =>
        button.matches(
            '[data-edit-url], [data-mix-operations="editSubscriptionModalHandler"], [data-testid*="edit-subscription"], [data-testid*="manage-subscription"]',
        ),
    );
    if (edits.length) return edits.length === 1 ? edits[0] : null;

    // On Amazon AU the image and details buttons share an accessible name. Only the
    // details button contains both the product title and the delivery frequency.
    const titles = tile.querySelectorAll<HTMLElement>('button > [data-testid="product-title"]');
    if (titles.length) {
        const title = titles[0];
        const details = title?.closest('button');
        const name = title?.textContent?.trim();
        if (
            titles.length !== 1 ||
            !title ||
            !visible(title) ||
            !name ||
            !details ||
            !buttons.includes(details) ||
            details.form ||
            details.closest('[data-testid="product-skip-button"]') ||
            !details.querySelector('[data-testid="product-qty-frequency"]') ||
            details.getAttribute('aria-label')?.trim() !== name
        )
            return null;
        return details;
    }
    const labelled = buttons.filter((button) => {
        const label = button.getAttribute('aria-label') || button.title || button.textContent;
        return /^(?:edit|manage|view or edit|update subscription|bearbeiten|verwalten|modifier|gérer|modifica|gestisci|editar|gestionar)\b|編集|管理/i.test(
            label?.trim() ?? '',
        );
    });
    return labelled.length === 1 ? labelled[0] : null;
}

export function readCard(element: HTMLElement): Card | null {
    if (!visible(element) || element.querySelector('.subscription-notification-title-container.info-notification'))
        return null;

    const detail = element.matches(TILE);
    const delivery = element.closest<HTMLElement>(DELIVERY);
    const scope = detail
        ? element.closest<HTMLElement>(DETAIL)
        : (delivery ?? element.closest<HTMLElement>(`${GRID}, ${LEGACY}`));
    if (!scope || (!detail && !delivery && inactive())) return null;

    const trigger = detail
        ? detailTrigger(element)
        : (element.querySelector<HTMLElement>('.subscription-image-container > span') ??
          (element.matches('[data-mix-operations="editSubscriptionModalHandler"]') ? element : null));
    if (!trigger || !usable(trigger)) return null;

    const candidates = new Set<string>();
    try {
        for (const node of new Set([element, trigger])) {
            const editUrl = node.dataset['editUrl'];
            const urlId = editUrl ? readId(localUrl(editUrl)) : null;
            const dataId = node.dataset['subscriptionId'];
            if (urlId) candidates.add(urlId);
            if (dataId) candidates.add(dataId);
        }
    } catch {
        return null;
    }
    if (candidates.size > 1) return null;
    const id = candidates.values().next().value ?? null;
    if (!detail && !id) return null;
    return { element, trigger, id, scope, name: productName(element) };
}

export function checkCard(card: Card) {
    const live = readCard(card.element);
    if (
        !live ||
        live.id !== card.id ||
        live.scope !== card.scope ||
        live.trigger !== card.trigger ||
        live.name !== card.name
    ) {
        throw new CancellationError('changed');
    }
}

export function snapshot(scope: HTMLElement): Card[] {
    const cards: Card[] = [];
    const seen = new Map<string, string>();
    const detail = scope.matches(DETAIL);
    for (const element of scope.querySelectorAll<HTMLElement>(detail ? TILE : CARD)) {
        const card = readCard(element);
        if (!card || card.scope !== scope) {
            if (detail && visible(element)) throw new CancellationError('changed');
            continue;
        }
        if (card.id && seen.has(card.id)) {
            if (detail || !sameProduct(seen.get(card.id) ?? '', card.name)) throw new CancellationError('changed');
            continue;
        }
        if (card.id) seen.set(card.id, card.name);
        cards.push(card);
    }
    return cards;
}

export function asSubscription(card: Card, index: number): Subscription {
    if (!card.id) throw new CancellationError('wrongItem');
    return { id: card.id, name: card.name || `Subscription ${index + 1}` };
}
