// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beforeSubmission, matchesConfirmation, waitForConfirmation } from './cancelCompletion';
import { openDialog, prepareSubmit } from './editSubscription';
import { CancellationError, WAIT_MS } from './job';
import { readCard } from './subscriptionCard';
import { retryFnAsync } from './retry';

const coffee = { id: 'A', name: 'House blend coffee beans' };

beforeEach(() => {
    document.body.innerHTML = '';
    history.replaceState({}, '', '/auto-deliveries/subscriptionList');
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function banner(text: string, title?: string) {
    const notice = document.createElement('div');
    notice.id = 'page-level-success-alert';
    notice.className = 'a-alert-success';
    notice.textContent = text;
    if (title) {
        const body = document.createElement('div');
        body.className = 'a-alert-content';
        const strong = document.createElement('strong');
        strong.textContent = title;
        body.append(strong);
        notice.append(body);
    }
    document.body.append(notice);
    return notice;
}

describe('recognising cancellation confirmations', () => {
    it.each([
        'You have cancelled your subscription to House blend coffee beans',
        'Your subscription has been canceled.',
        'Ihr Spar-Abo wurde gekündigt.',
        'Votre abonnement a été résilié.',
        'Abbonamento annullato',
        'Suscripción cancelada',
        '定期おトク便をキャンセルしました',
    ])('recognises an explicit confirmation in “%s”', (text) => {
        expect(matchesConfirmation(banner(text), coffee)).toBe(true);
    });

    it.each([
        ['House blend coffee beans', 'House blend coffee beans.'],
        ['House blend coffee beans', 'House blend coffee beans'],
        ['Coffee Co.', 'Coffee Co.'],
        ['Coffee Co.', 'Coffee Co..'],
        ['Coffee 1.5 kg', 'Coffee 1.5 kg.'],
    ])('recognises the subscription “%s” when the confirmation highlights “%s”', (name, highlighted) => {
        const alert = banner('Cancellation confirmed You have cancelled your subscription to ', highlighted);
        expect(matchesConfirmation(alert, { id: 'A', name }, true)).toBe(true);
    });

    it('handles the same full stop when the confirmation has no bold formatting', () => {
        expect(
            matchesConfirmation(
                banner('You have cancelled your subscription to Coffee Co.'),
                { id: 'A', name: 'Coffee Co.' },
                true,
            ),
        ).toBe(true);
        expect(
            matchesConfirmation(
                banner('You have cancelled your subscription to House blend coffee beans.'),
                coffee,
                true,
            ),
        ).toBe(true);
    });

    it('still rejects a different product variant or ID when the title includes a full stop', () => {
        const prefix = 'Cancellation confirmed You have cancelled your subscription to ';
        expect(() => matchesConfirmation(banner(prefix, coffee.name + ' decaf.'), coffee)).toThrow('wrongItem');
        expect(() => matchesConfirmation(banner(prefix, 'Coffee 1.5 kg.'), { id: 'A', name: 'Coffee 15 kg' })).toThrow(
            'wrongItem',
        );
        const other = banner(prefix, coffee.name + '.');
        other.dataset['subscriptionId'] = 'B';
        expect(() => matchesConfirmation(other, coffee)).toThrow('wrongItem');
    });

    it('only tolerates one extra full stop at the end of the cancellation sentence', () => {
        const prefix = 'Cancellation confirmed You have cancelled your subscription to ';
        expect(() => matchesConfirmation(banner(prefix, coffee.name + '..'), coffee)).toThrow('wrongItem');
        expect(() => matchesConfirmation(banner('Cancellation confirmed', coffee.name + '.'), coffee)).toThrow(
            'wrongItem',
        );
    });

    it.each([
        'Cancellation confirmed',
        'Order cancellation confirmed',
        'Delivery date changed',
        'Subscription updated',
        'Your order was canceled',
        'Cannot cancel your subscription',
        'You have not cancelled your subscription.',
        'If you cancelled your subscription you can resubscribe.',
        'You have cancelled your subscription to',
        'Address updated',
    ])('does not accept “%s” as success', (text) => {
        expect(matchesConfirmation(banner(text), coffee)).toBe(false);
    });

    it('rejects a different product or subscription ID', () => {
        expect(() => matchesConfirmation(banner('You have cancelled your subscription to Milk'), coffee)).toThrow(
            'wrongItem',
        );
        expect(() =>
            matchesConfirmation(banner('Cancellation confirmed', 'House blend coffee beans decaf'), coffee),
        ).toThrow('wrongItem');
        const alert = banner('Cancellation confirmed', 'Another product');
        expect(() => matchesConfirmation(alert, coffee)).toThrow('wrongItem');
        alert.dataset['subscriptionId'] = 'B';
        expect(() => matchesConfirmation(alert, { ...coffee, name: 'Another product' })).toThrow('wrongItem');
    });

    it('ignores an unchanged earlier banner, then detects updated confirmation text', async () => {
        const previous = banner('Cancellation confirmed');
        const signal = new AbortController().signal;
        const result = waitForConfirmation(coffee, signal, beforeSubmission());
        const resolved = vi.fn();
        void result.then(resolved);
        document.body.append(document.createElement('section'));
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(resolved).not.toHaveBeenCalled();
        previous.textContent = 'You have cancelled your subscription to House blend coffee beans';
        await expect(result).resolves.toBe(true);
    });

    it('waits for separate evidence on an ID-less redirect', async () => {
        history.replaceState({}, '', '/?snsActionCompleted=cancelSubscription');
        const result = waitForConfirmation(coffee, new AbortController().signal);
        banner('Your subscription has been cancelled.');
        await expect(result).resolves.toBe(true);
    });

    it('times out without advancing after an ambiguous success', async () => {
        vi.useFakeTimers();
        const previous = beforeSubmission();
        banner('Your address was updated.');
        const result = expect(waitForConfirmation(coffee, new AbortController().signal, previous)).rejects.toThrow(
            'unclear',
        );
        await vi.advanceTimersByTimeAsync(15_000);
        await result;
    });

    it('accepts an ID-specific cancellation response without relying on language', () => {
        const alert = banner('OK');
        alert.dataset['subscriptionId'] = 'A';
        alert.dataset['action'] = 'cancelSubscription';
        expect(matchesConfirmation(alert, coffee)).toBe(true);
    });
});

function setupCard() {
    document.body.innerHTML =
        '<div id="mysContainer"><div class="subscription-card" data-subscription-id="A"><div class="subscription-image-container"><span>Image</span></div></div></div>';
    const element = document.querySelector<HTMLElement>('.subscription-card');
    const card = element && readCard(element);
    if (!card) throw new Error('Missing fixture card');
    return card;
}

function showDialog() {
    document.body.insertAdjacentHTML(
        'beforeend',
        `<div class="a-popover-modal" aria-hidden="false">
        <div class="editSubscriptionContent">
        <a class="t-action-type-CANCEL" href="#cancel">Cancel subscription</a>
        <div class="subActionContent"><form action="/auto-deliveries/ajax/cancelSubscriptionAction?subscriptionId=A">
        <button type="submit">Cancel</button></form></div>
        </div></div>`,
    );
    document.querySelector('a')?.addEventListener('click', (event) => event.preventDefault());
}

describe('modal ownership', () => {
    it('does not reuse an already open dialog', async () => {
        const card = setupCard();
        showDialog();
        await expect(openDialog(card, new AbortController().signal)).rejects.toThrow('interrupted');
    });

    it('disconnects after ten seconds and does not click a later modal', async () => {
        vi.useFakeTimers();
        const card = setupCard();
        const result = expect(openDialog(card, new AbortController().signal)).rejects.toThrow('timeout');
        await vi.advanceTimersByTimeAsync(WAIT_MS);
        await result;
        const listener = vi.fn();
        showDialog();
        document.querySelector('a')?.addEventListener('click', listener);
        await vi.advanceTimersByTimeAsync(100);
        expect(listener).not.toHaveBeenCalled();
    });

    it.each(['removed', 'disabled', 'formaction', 'different-id', 'hidden', 'aborted'])(
        'revalidates %s after storage resolves',
        async (scenario) => {
            const card = setupCard();
            card.trigger.addEventListener('click', showDialog);
            const controller = new AbortController();
            const dialog = await openDialog(card, controller.signal);
            const click = await prepareSubmit(dialog, 'A', controller.signal);
            const button = document.querySelector('button');
            if (!button?.form) throw new Error('Missing submit control');
            const submitted = vi.fn();
            button.addEventListener('click', submitted);
            if (scenario === 'removed') button.remove();
            if (scenario === 'disabled') button.disabled = true;
            if (scenario === 'formaction') button.formAction = '/other-action';
            if (scenario === 'different-id')
                button.form.action = '/auto-deliveries/ajax/cancelSubscriptionAction?subscriptionId=B';
            if (scenario === 'hidden') dialog.content.parentElement?.setAttribute('aria-hidden', 'true');
            if (scenario === 'aborted') controller.abort(new CancellationError('interrupted'));
            expect(click).toThrow();
            expect(submitted).not.toHaveBeenCalled();
        },
    );
});

it('retries only the failed storage call and preserves its final error without another delay', async () => {
    vi.useFakeTimers();
    const failure = new Error('Storage unavailable');
    const operation = vi.fn().mockRejectedValue(failure);
    const result = expect(retryFnAsync(operation)).rejects.toBe(failure);
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    expect(operation).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
});
