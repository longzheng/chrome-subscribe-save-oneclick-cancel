import { sameProduct, visible } from './common';
import { CancellationError, type Subscription } from './job';
import { destination } from './deliveries';
import { CARD, DELIVERY, DETAIL, GRID, HUB, INJECTED, LEGACY, readCard, type Card } from './subscriptionCard';
import { control } from './ui';
import { t } from './messages';

export type Selection =
    | { kind: 'item'; card: Card }
    | { kind: 'group'; scope: HTMLElement }
    | { kind: 'hub'; hub: HTMLElement };

const SCOPE = [GRID, LEGACY, DETAIL, DELIVERY, HUB].join(', ');
const HEADER = '#subscriptions-desktop-section-heading #cardHeader';
const WATCH = [CARD, SCOPE, HEADER].join(', ');

function placement(scope: HTMLElement) {
    if (scope.matches(GRID)) return document.querySelector<HTMLElement>(HEADER);
    if (scope.matches(LEGACY)) return scope.querySelector<HTMLElement>('.subscription-filters-row-thick');
    if (scope.matches(DELIVERY)) return scope.querySelector<HTMLElement>('.delivery-information-container');
    return scope;
}

function label(node: HTMLButtonElement, text: string, accessible = text) {
    const span = node.querySelector('span');
    if (span && span.textContent !== text) span.textContent = text;
    node.setAttribute('aria-label', accessible);
}

// The observer only maintains buttons. Queue advancement never depends on a DOM mutation.
export class Controls {
    private readonly cards = new Map<HTMLElement, { card: Card; button: HTMLButtonElement }>();
    private readonly groups = new Map<HTMLElement, HTMLButtonElement>();
    private readonly observer = new MutationObserver((records) => this.update(records));
    private busy = false;

    constructor(private readonly select: (selection: Selection) => void) {}

    start() {
        this.refresh();
        this.observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true,
            attributeFilter: [
                'data-edit-url',
                'data-mix-operations',
                'data-testid',
                'data-subscription-id',
                'data-manageurl',
                'data-product-title',
                'href',
                'hidden',
                'aria-hidden',
                'aria-disabled',
                'aria-label',
                'disabled',
                'inert',
                'title',
                'alt',
                'class',
                'style',
            ],
        });
    }

    disconnect() {
        this.observer.disconnect();
    }

    setBusy(busy: boolean) {
        this.busy = busy;
        for (const { button } of this.cards.values()) button.disabled = busy;
        for (const button of this.groups.values()) button.disabled = busy;
    }

    // Reuse the current cards while waiting for the next product. Only openDialog is
    // allowed to act on the match, and it checks the live card again first.
    findOnList(item: Subscription) {
        let match: Card | null = null;
        for (const { card } of this.cards.values()) {
            if (card.id !== item.id || !card.element.isConnected || !card.scope.matches(`${GRID}, ${LEGACY}`)) continue;
            if (card.name && !/^Subscription \d+$/.test(item.name) && !sameProduct(card.name, item.name)) {
                throw new CancellationError('wrongItem');
            }
            match = card;
        }
        return match;
    }

    refresh() {
        this.reconcile(
            new Set([...this.cards.keys(), ...this.groups.keys(), ...document.querySelectorAll<HTMLElement>(WATCH)]),
        );
    }

    private update(records: MutationRecord[]) {
        const changes = new Set<HTMLElement>();
        let removed = false;
        const collect = (node: HTMLElement) => {
            if (node.matches(WATCH) || this.cards.has(node) || this.groups.has(node)) changes.add(node);
            for (const child of node.querySelectorAll<HTMLElement>(WATCH)) changes.add(child);
        };
        for (const record of records) {
            const target = record.type === 'characterData' ? record.target.parentElement : record.target;
            if (!(target instanceof HTMLElement) || target.closest(`${INJECTED}, [data-oneclick-panel]`)) continue;
            if (
                record.type === 'childList' &&
                !record.removedNodes.length &&
                Array.from(record.addedNodes).every((node) => node instanceof HTMLElement && node.matches(INJECTED))
            )
                continue;
            const enclosing = target.closest<HTMLElement>(`${CARD}, ${SCOPE}, ${HEADER}`);
            if (enclosing) changes.add(enclosing);
            if (record.type === 'attributes') {
                if (
                    !target.matches(`${CARD}, ${SCOPE}`) &&
                    !enclosing &&
                    !target.querySelector(WATCH) &&
                    !this.cards.has(target) &&
                    !this.groups.has(target)
                )
                    continue;
                collect(target);
            } else {
                for (const node of record.addedNodes) if (node instanceof HTMLElement) collect(node);
                if (record.removedNodes.length) removed = true;
            }
        }
        if (removed) {
            for (const [node, entry] of this.cards)
                if (!node.isConnected || !entry.button.isConnected) changes.add(node);
            for (const [scope, button] of this.groups)
                if (!scope.isConnected || !button.isConnected) changes.add(scope);
        }
        if (changes.size) this.reconcile(changes);
    }

    private reconcile(changes: Set<HTMLElement>) {
        const groups = new Set<HTMLElement>();
        for (const element of changes) {
            if (element.matches(SCOPE) || this.groups.has(element)) groups.add(element);
            if (element.matches(HEADER)) {
                const grid = document.querySelector<HTMLElement>(GRID);
                if (grid) groups.add(grid);
            }
            const old = this.cards.get(element);
            if (!old && !element.matches(CARD)) continue;
            const card = element.matches(CARD) ? readCard(element) : null;
            if (old) groups.add(old.card.scope);
            if (!card) {
                old?.button.remove();
                this.cards.delete(element);
                continue;
            }
            groups.add(card.scope);
            const button =
                old?.button ??
                control('item', () => {
                    const entry = this.cards.get(element);
                    if (entry) this.select({ kind: 'item', card: entry.card });
                });
            this.cards.set(element, { card, button });
            label(button, t('oneClick'), card.name ? `${t('oneClick')} · ${card.name}` : t('item'));
            this.mount(element, button);
        }
        for (const scope of groups) this.group(scope);
    }

    private mount(parent: HTMLElement, button: HTMLButtonElement, first = false) {
        button.disabled = this.busy;
        if (button.parentElement === parent) return;
        // Amazon sometimes clones rendered markup, including our button but not its listeners.
        for (const clone of parent.querySelectorAll(
            `:scope > button[data-oneclick-control="${button.dataset['oneclickControl']}"]`,
        ))
            clone.remove();
        if (first) parent.prepend(button);
        else parent.append(button);
    }

    private group(scope: HTMLElement) {
        const old = this.groups.get(scope);
        const hub = scope.matches(HUB);
        const list = scope.matches(`${GRID}, ${LEGACY}`);
        const parent = placement(scope);
        const ids = new Set<string | HTMLElement>();
        if (!hub)
            for (const { card } of this.cards.values()) if (card.scope === scope) ids.add(card.id ?? card.element);
        if (!scope.matches(SCOPE) || !visible(scope) || !parent || (hub ? !destination(scope) : !ids.size)) {
            old?.remove();
            this.groups.delete(scope);
            return;
        }
        const button =
            old ??
            control(list ? 'list' : 'delivery', () => {
                this.select(hub ? { kind: 'hub', hub: scope } : { kind: 'group', scope });
            });
        this.groups.set(scope, button);
        label(button, list ? t(ids.size === 1 ? 'acceptOne' : 'listMany', ids.size) : t('delivery'));
        this.mount(parent, button, scope.matches(DETAIL));
    }
}
