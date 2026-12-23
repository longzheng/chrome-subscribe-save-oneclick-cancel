// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import * as cards from './subscriptionCard';
import { Controls } from './subscriptions';

let controls: Controls;

afterEach(() => {
    controls.disconnect();
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

function grid(count: number) {
    document.body.innerHTML =
        '<div id="subscriptions-desktop-section-heading"><div id="cardHeader"></div></div><div id="subscriptionsDesktopGridLayout"></div>';
    const container = document.getElementById('subscriptionsDesktopGridLayout');
    if (!container) throw new Error('Missing test grid');
    for (let i = 0; i < count; i++) {
        const card = document.createElement('div');
        card.dataset['mixOperations'] = 'editSubscriptionModalHandler';
        card.dataset['editUrl'] = `/edit?subscriptionId=${i}`;
        card.innerHTML = `<h3>Product ${i}</h3>`;
        container.append(card);
    }
    controls = new Controls(vi.fn());
    controls.start();
    return container;
}

const flush = async () => new Promise((resolve) => setTimeout(resolve, 5));

it('only rechecks the changed card on a 100-item page, without accessing extension storage', async () => {
    const read = vi.spyOn(cards, 'readCard');
    const container = grid(100);
    expect(read).toHaveBeenCalledTimes(100);
    read.mockClear();
    const title = container.querySelector('h3')?.firstChild;
    if (!title) throw new Error('Missing test product name');
    for (let i = 0; i < 10; i++) {
        title.textContent = `New name ${i}`;
        await flush();
    }
    expect(read).toHaveBeenCalledTimes(10);
    for (let i = 0; i < 50; i++) expect(controls.findOnList({ id: 'missing', name: 'Missing product' })).toBeNull();
    expect(controls.findOnList({ id: '99', name: 'Product 99' })?.name).toBe('Product 99');
    expect(read).toHaveBeenCalledTimes(10);
    expect(container.querySelector('button')?.getAttribute('aria-label')).toContain('New name 9');
    expect(document.querySelector('[data-oneclick-control="list"]')?.textContent).toContain('100 subscriptions');
});

it('removes controls when all cards disappear and ignores unrelated updates', async () => {
    const container = grid(2);
    const read = vi.spyOn(cards, 'readCard');
    for (let i = 0; i < 50; i++) document.body.append(document.createElement('section'));
    await flush();
    expect(read).not.toHaveBeenCalled();
    container.replaceChildren();
    await flush();
    expect(document.querySelector('[data-oneclick-control]')).toBeNull();
});
