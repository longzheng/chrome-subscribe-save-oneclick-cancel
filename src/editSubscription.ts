import { localUrl, readId, sameProduct, usable, visible, waitFor } from './common';
import { CancellationError } from './job';
import { checkCard, type Card } from './subscriptionCard';

const MODAL = '.a-popover-modal .editSubscriptionContent';

export interface Dialog {
    content: HTMLElement;
    action: HTMLElement;
    id: string;
    name: string;
}

function activeDialogs() {
    return Array.from(document.querySelectorAll<HTMLElement>(MODAL)).filter(visible);
}

function linkId(action: HTMLElement) {
    const link = action.closest<HTMLAnchorElement>('a[href]') ?? action.querySelector<HTMLAnchorElement>('a[href]');
    const href = link?.getAttribute('href');
    if (!href || href.startsWith('#')) return null;
    return readId(localUrl(href));
}

function checkIdentity(dialog: Dialog) {
    const { content, action, id, name } = dialog;
    const titles = [
        content.dataset['productTitle'],
        ...Array.from(
            content.querySelectorAll(
                '[data-testid*="product-title"], .subscription-product-title, .product-title, .productInformation h2',
            ),
            (node) => node.textContent.trim(),
        ),
    ];
    const ids = [content.dataset['subscriptionId'], action.dataset['subscriptionId'], linkId(action)];
    if (
        ids.some((value) => value && value !== id) ||
        titles.some((title) => title && name && !sameProduct(name, title))
    ) {
        throw new CancellationError('wrongItem');
    }
    return Boolean(name && titles.some(Boolean));
}

export async function openDialog(card: Card, signal: AbortSignal): Promise<Dialog> {
    signal.throwIfAborted();
    checkCard(card);
    if (activeDialogs().length) throw new CancellationError('interrupted');
    card.trigger.click();
    return waitFor(() => {
        const dialogs = activeDialogs();
        if (dialogs.length > 1) throw new CancellationError('wrongItem');
        const content = dialogs[0];
        if (!content) return null;
        const actions = Array.from(content.querySelectorAll<HTMLElement>('.t-action-type-CANCEL')).filter(usable);
        if (actions.length > 1) throw new CancellationError('changed');
        const action = actions[0];
        if (!action) return null;
        const discovered = linkId(action);
        const id = card.id ?? discovered;
        if (!id) throw new CancellationError('wrongItem');
        const dialog = { content, action, id, name: card.name };
        // The AU product button has no subscription ID. Match the dialog to the
        // selected title before accepting the ID from the cancellation link.
        const titleMatches = checkIdentity(dialog);
        if (!card.id && card.trigger.querySelector('[data-testid="product-title"]') && !titleMatches) return null;
        return dialog;
    }, signal);
}

export function verifyDialog(dialog: Dialog, id: string) {
    const dialogs = activeDialogs();
    if (dialogs.length !== 1 || dialogs[0] !== dialog.content || dialog.id !== id)
        throw new CancellationError('wrongItem');
    checkIdentity(dialog);
}

export function closeDialog(dialog: Dialog) {
    const close = dialog.content.closest('.a-popover-modal')?.querySelector<HTMLElement>('.a-button-close');
    if (!close || !usable(close)) throw new CancellationError('changed');
    close.click();
}

function submitControl(dialog: Dialog, expectedId: string) {
    verifyDialog(dialog, expectedId);
    const controls = Array.from(
        dialog.content.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
            '.subActionContent form input[type="submit"], .subActionContent form button[type="submit"]',
        ),
    ).filter(usable);
    if (controls.length > 1) throw new CancellationError('changed');
    const control = controls[0];
    if (!control) return null;
    const form = control.form;
    if (!form || !form.contains(control) || !form.hasAttribute('action') || !dialog.content.contains(form))
        throw new CancellationError('wrongItem');
    const url = localUrl(form.action);
    if (
        !/^\/(?:auto-deliveries|gp\/subscribe-and-save)\/(?:ajax\/)?cancelSubscriptionAction\/?$/i.test(url.pathname) ||
        readId(url) !== expectedId ||
        control.hasAttribute('formaction') ||
        Array.from(form.elements).some(
            (field) =>
                field.getAttribute('name') === 'subscriptionId' &&
                (!(field instanceof HTMLInputElement) || field.value !== expectedId),
        )
    ) {
        throw new CancellationError('wrongItem');
    }
    return control;
}

export async function prepareSubmit(dialog: Dialog, expectedId: string, signal: AbortSignal) {
    signal.throwIfAborted();
    await waitFor(() => {
        verifyDialog(dialog, expectedId);
        if (!dialog.content.contains(dialog.action) || !usable(dialog.action)) throw new CancellationError('wrongItem');
        return dialog.content.querySelector('.subActionContent');
    }, signal);
    signal.throwIfAborted();
    dialog.action.click();
    const control = await waitFor(() => submitControl(dialog, expectedId), signal);

    // Storage writes are asynchronous. Revalidate immediately before the one allowed click.
    return () => {
        signal.throwIfAborted();
        if (submitControl(dialog, expectedId) !== control) throw new CancellationError('changed');
        control.click();
    };
}
