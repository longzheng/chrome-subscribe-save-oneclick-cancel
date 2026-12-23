import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { chromium } from 'playwright';
import { archive, verifyZip } from '../scripts/verify-zip.mjs';
import {
    batchButton,
    deliveryButton,
    detail,
    detailPath,
    fixture,
    grid,
    hub,
    itemButton,
    legacy,
    listPath,
    listUrl,
    oldCards,
    origin,
    products,
    titleButtonDelivery,
} from './fixtures.mjs';

const root = mkdtempSync(join(tmpdir(), 'oneclick-browser-'));
const pages = new Map();
let context;
let errors = [];
let submissions = [];

before(async () => {
    verifyZip();
    execFileSync('unzip', ['-q', archive, '-d', root]);
    context = await chromium.launchPersistentContext('', {
        headless: true,
        channel: 'chromium',
        args: [
            '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND',
            '--disable-extensions-except=' + root,
            '--load-extension=' + root,
        ],
    });
    await context.route(/^https?:/, async (route) => {
        const req = route.request();
        if (req.method() !== 'GET' || !req.isNavigationRequest()) {
            if (req.method() !== 'GET' || req.resourceType() !== 'image')
                errors.push('Unexpected ' + req.resourceType() + ' request');
            return route.abort();
        }
        const html = pages.get(req.frame().page());
        if (!html) return route.abort();
        await route.fulfill({ status: 200, contentType: 'text/html', body: html(new URL(req.url())) });
    });
});

after(async () => {
    await context?.close();
    rmSync(root, { recursive: true, force: true });
});

const worker = async () =>
    context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 8000 }));
beforeEach(async () => {
    submissions = [];
    errors = [];
    await (await worker()).evaluate(() => chrome.storage.session.clear());
});
afterEach(async () => {
    for (const page of pages.keys()) await page.close();
    pages.clear();
    assert.deepEqual(errors, []);
});

async function pageFor(document, url = listUrl) {
    const page = await context.newPage();
    page.setDefaultTimeout(4000);
    pages.set(page, typeof document === 'function' ? document : () => document);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (msg) => {
        if (msg.text().startsWith('fixture-submit ')) submissions.push(msg.text().split(' ')[1]);
        if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.goto(url);
    return page;
}
const action = (p, name) => p.getByRole('button', { name, exact: true });
const panel = (p) => p.locator('[data-oneclick-panel] section');
const expectMessage = async (p, label) => {
    await panel(p).getByText(label, { exact: true }).first().waitFor();
};
async function approve(p, selector = batchButton) {
    await p.locator(selector).click();
    await p.getByRole('dialog').locator('button.danger').click();
}
async function submitted(p, id) {
    await p.waitForFunction((expected) => window.submitted?.includes(expected), id);
}
async function success(p, id) {
    await Promise.all([p.waitForEvent('load'), p.evaluate((value) => window.confirmed(value), id)]);
}
async function idle(p) {
    await p.waitForTimeout(150);
    assert.deepEqual(submissions, []);
}

test('a seven-item AJAX batch advances exactly once for each confirmed item', async () => {
    const ids = Object.keys(products);
    const p = await pageFor(grid(ids));
    await approve(p);
    for (const [index, id] of ids.entries()) {
        await submitted(p, id);
        assert.deepEqual(submissions, ids.slice(0, index + 1));
        await success(p, id);
    }
    await expectMessage(p, 'Cancellation complete');
    await expectMessage(p, '7 of 7 confirmed');
    await action(p, 'Done').click();
    assert.deepEqual(submissions, ids);
});

test('cancelling all three subscriptions finishes when the list shrinks to zero', async () => {
    const ids = ['A', 'B', 'C'];
    const p = await pageFor(() => {
        const active = ids.filter((id) => !submissions.includes(id));
        return active.length ? grid(active, { productHeading: true }) : fixture('<h4>No active subscriptions</h4>');
    }, origin + '/auto-deliveries');
    await action(p, 'Cancel these 3 subscriptions').click();
    const review = p.getByRole('dialog');
    await review.waitFor();
    assert.deepEqual(
        await review.locator('li .name').allTextContents(),
        ids.map((id) => products[id]),
    );
    assert.equal(await review.locator('li input:checked').count(), 3);
    await review.getByRole('button', { name: 'Cancel 3 subscriptions', exact: true }).click();
    for (const [index, id] of ids.entries()) {
        await submitted(p, id);
        assert.deepEqual(submissions, ids.slice(0, index + 1));
        assert.equal(await p.locator(itemButton).count(), 3 - index);
        await success(p, id);
    }
    await expectMessage(p, '3 of 3 confirmed');
    await p.getByRole('heading', { name: 'No active subscriptions' }).waitFor();
    assert.equal(await p.locator(itemButton).count(), 0);
    assert.equal(await p.locator(batchButton).count(), 0);
    await action(p, 'Done').click();
    await panel(p).waitFor({ state: 'detached' });
    await p.reload();
    assert.deepEqual(submissions, ids);
    assert.deepEqual(await (await worker()).evaluate(() => chrome.storage.session.get()), {});
});

test('a single click works on a legacy card without a bulk queue', async () => {
    const p = await pageFor(legacy(['A'], false, { hashLink: true }));
    await p.locator(itemButton).click();
    await submitted(p, 'A');
    await success(p, 'A');
    await expectMessage(p, 'Cancellation complete');
});

test('a delivery opened from the hub can run once in the same tab', async () => {
    const p = await pageFor(
        (url) => (url.pathname === listPath ? grid(['A', 'B']) : url.search ? detail(['A', 'B']) : hub()),
        origin + '/auto-deliveries',
    );
    await approve(p, deliveryButton);
    await submitted(p, 'B');
    assert.equal(p.url(), origin + detailPath);
    await success(p, 'B');
    await submitted(p, 'A');
    await success(p, 'A');
    await expectMessage(p, 'Cancellation complete');
    assert.deepEqual(submissions, ['B', 'A']);
});

test('a delivery with product title buttons opens a review above the grid and only edits selected products', async () => {
    const p = await pageFor(
        (url) => (url.search ? titleButtonDelivery(['A', 'B', 'C']) : hub()),
        origin + '/auto-deliveries',
    );
    await p.locator(deliveryButton).click();
    const review = p.getByRole('dialog');
    await review.waitFor();
    assert.deepEqual(await review.locator('li .name').allTextContents(), [products.A, products.B, products.C]);
    assert.equal(await p.locator(itemButton).count(), 3);
    assert.equal(await p.locator('.a-popover-modal').count(), 0);
    const group = await p.locator(deliveryButton).boundingBox();
    const first = await p.getByTestId('desktop-subscription-tile').first().boundingBox();
    assert.ok(group && first && group.y + group.height <= first.y && group.x === first.x);
    await review.getByRole('checkbox', { name: 'Select all' }).uncheck();
    await review.getByRole('checkbox', { name: products.B }).check();
    await review.locator('button.danger').click();
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['B']);
});

test('a future delivery with no Skip button opens the product title, never the image', async () => {
    const p = await pageFor(titleButtonDelivery(['A', 'B'], { withSkip: false }), origin + detailPath);
    await p.locator(itemButton).last().click();
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['B']);
});

test('a different product heading in the delivery dialog blocks discovery before opening the form', async () => {
    const p = await pageFor(titleButtonDelivery(['A'], { dialogId: 'B' }), origin + detailPath);
    await p.locator(itemButton).click();
    await panel(p)
        .getByText(/Cancellation paused|Confirming/)
        .first()
        .waitFor();
    assert.deepEqual(submissions, []);
    await expectMessage(p, 'The subscription details don’t match. Check the selected product before continuing.');
    assert.equal(await p.locator('.subActionContent form').count(), 0);
    await idle(p);
});

test('a delivery title button waits for a late product heading before trusting the dialog ID', async () => {
    const p = await pageFor(titleButtonDelivery(['A'], { productHeading: false }), origin + detailPath);
    await p.locator(itemButton).click();
    const details = p.locator('.editSubscriptionContent');
    await details.waitFor();
    await idle(p);
    assert.equal(await details.locator('form').count(), 0);
    await details.evaluate((el, title) => {
        el.insertAdjacentHTML('afterbegin', '<div class="productInformation"><h2></h2></div>');
        el.querySelector('h2').textContent = title;
    }, products.A);
    await submitted(p, 'A');
    assert.deepEqual(submissions, ['A']);
});

test('a delivery cannot use missing, ambiguous or conflicting product buttons', async () => {
    const p = await pageFor(titleButtonDelivery(['A']), origin + detailPath);
    const item = p.locator(itemButton);
    const title = p.locator('button:has([data-testid="product-title"])');
    await item.waitFor();
    await title.evaluate((el) => el.setAttribute('aria-label', 'Another product'));
    await item.waitFor({ state: 'detached' });
    await title.evaluate((el) => {
        el.setAttribute('aria-label', el.querySelector('[data-testid="product-title"]').textContent);
        el.disabled = true;
    });
    await idle(p);
    assert.equal(await p.locator(deliveryButton).count(), 0);
    await title.evaluate((el) => {
        el.disabled = false;
        el.after(el.cloneNode(true));
    });
    await idle(p);
    assert.equal(await item.count(), 0);
    await title.last().evaluate((el) => el.remove());
    await item.waitFor();
    await title.evaluate((el) => el.remove());
    await item.waitFor({ state: 'detached' });
    assert.equal(await p.locator(deliveryButton).count(), 0);
    await idle(p);
});

test('opening B normally after a failed edit on A never submits B', async () => {
    const p = await pageFor(
        grid(['A'], { silent: true, extra: '<button id="edit-b" onclick="edit(\'B\')">Edit B</button>' }),
    );
    await p.locator(itemButton).click();
    await expectMessage(p, 'In progress');
    await p.locator('#edit-b').click();
    await expectMessage(p, 'Check this subscription');
    await idle(p);
});

for (const [name, options] of Object.entries({
    'dialog ID mismatch': { dialogId: 'B' },
    'form ID mismatch': { formId: 'B' },
    'unrelated action': { path: '/auto-deliveries/ajax/updateAddress' },
    'wrong origin': { path: 'https://www.amazon.ca/auto-deliveries/ajax/cancelSubscriptionAction' },
})) {
    test(`rejects ${name}`, async () => {
        const p = await pageFor(grid(['A'], options));
        await p.locator(itemButton).click();
        await expectMessage(p, 'Check this subscription');
        await idle(p);
    });
}

test('a stale delivery link, a reload and revisiting the destination are inert', async () => {
    const p = await pageFor(detail(['A']), origin + detailPath + '&oneClickCancelDelivery=true');
    await p.locator(deliveryButton).waitFor();
    await idle(p);
    await p.reload();
    await p.locator(deliveryButton).waitFor();
    await idle(p);
    await p.goto(origin + detailPath);
    await idle(p);
});

test('a second tab cannot read or duplicate an active batch', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    const other = await pageFor(grid(['A', 'B']));
    await other.locator(batchButton).waitFor();
    assert.equal(await panel(other).count(), 0);
    await other.locator(itemButton).first().click();
    await panel(other)
        .getByText(/Another cancellation is active/)
        .waitFor();
    assert.deepEqual(submissions, ['A']);
    await success(p, 'A');
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('a reported error remains paused after reload until the user chooses retry', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<div class="a-alert-error">Error</div>'));
    await expectMessage(p, 'Check this subscription');
    await p.reload();
    await expectMessage(p, 'Check this subscription');
    assert.deepEqual(submissions, ['A']);
    await action(p, 'Retry').click();
    await action(p, 'Go back').click();
    assert.deepEqual(submissions, ['A']);
    await action(p, 'Retry').click();
    await action(p, 'Retry cancellation').click();
    await submitted(p, 'A');
    assert.deepEqual(submissions, ['A', 'A']);
});

test('updating an address cannot advance a pending subscription', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => window.banner('Address updated'));
    await p.waitForTimeout(200);
    assert.deepEqual(submissions, ['A']);
    await expectMessage(p, 'Confirming');
    await success(p, 'A');
    await submitted(p, 'B');
});

test('a redirect for another subscription pauses the active item', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await p.goto(origin + '/fmc/everyday-essentials-sns?snsActionCompleted=cancelSubscription&subscriptionId=B');
    await expectMessage(p, 'Check this subscription');
    assert.deepEqual(submissions, ['A']);
});

test('matching legacy success redirects continue the batch on the subscriptions page', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await p.goto(origin + '/fmc/everyday-essentials-sns?snsActionCompleted=cancelSubscription&subscriptionId=A');
    await p.waitForURL(listUrl);
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('a late card cannot start another item out of order', async () => {
    const p = await pageFor(grid(['A', 'B', 'C']));
    await approve(p);
    await submitted(p, 'A');
    pages.set(p, () => grid(['C']));
    await success(p, 'A');
    await expectMessage(p, 'In progress');
    assert.deepEqual(submissions, ['A']);
    await p.evaluate(() => window.addCard('B'));
    await submitted(p, 'B');
    await p.evaluate(() => window.addCard('A'));
    await p.waitForTimeout(150);
    assert.deepEqual(submissions, ['A', 'B']);
});

test('replacing card children restores its control and losing eligibility removes it', async () => {
    const p = await pageFor(grid(['A']));
    const card = p.locator('#card-A');
    await card.locator(itemButton).waitFor();
    await card.evaluate((el) => {
        el.textContent = 'Updated A';
    });
    await card.locator(itemButton).waitFor();
    assert.equal(await card.locator(itemButton).count(), 1);
    await card.evaluate((el) =>
        el.insertAdjacentHTML(
            'beforeend',
            '<span class="subscription-notification-title-container info-notification"></span>',
        ),
    );
    await p.locator(batchButton).waitFor({ state: 'detached' });
    assert.equal(await p.locator(itemButton).count(), 0);
});

test('recycled cards are counted once and point at their current subscription', async () => {
    const p = await pageFor(grid(['A']));
    await p.locator(itemButton).waitFor();
    await p.locator('#card-A').evaluate((el) => {
        el.dataset.editUrl = '/auto-deliveries/ajax/editSubscription?subscriptionId=B';
    });
    await action(p, 'Cancel 1 subscription').waitFor();
    await approve(p);
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['B']);
});

test('an old delivery batch returns to the list for item B', async () => {
    const p = await pageFor(
        (url) => (url.pathname === listPath ? grid(['A', 'B']) : legacy(['A', 'B'], true)),
        origin + '/auto-deliveries',
    );
    await approve(p, deliveryButton);
    await submitted(p, 'A');
    await success(p, 'A');
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('a detail page discovers both items before starting with the open dialog', async () => {
    const p = await pageFor(
        (url) => (url.pathname === listPath ? grid(['A', 'B']) : detail(['A', 'B'])),
        origin + detailPath,
    );
    await approve(p, deliveryButton);
    await submitted(p, 'B');
    await success(p, 'B');
    await submitted(p, 'A');
    assert.deepEqual(submissions, ['B', 'A']);
});

test('declining an ordinary delivery confirmation keeps it idle', async () => {
    const p = await pageFor(detail(['A', 'B']), origin + detailPath);
    await p.locator(deliveryButton).click();
    await action(p, 'Go back').click();
    await idle(p);
    assert.equal(await p.locator('.a-popover-modal').count(), 0);
});

test('missing close controls stop discovery before any item is submitted', async () => {
    const p = await pageFor(detail(['A', 'B'], { noClose: true }), origin + detailPath);
    await approve(p, deliveryButton);
    await panel(p)
        .getByText(/delivery or its controls changed/)
        .waitFor();
    await idle(p);
});

test('a hidden old delivery outside a grid is excluded from the list batch', async () => {
    const p = await pageFor(
        grid(['A'], {
            extra: `<div id="mydContainer" hidden><div class="delivery-card">${oldCards(['B'])}</div></div>`,
        }),
    );
    await action(p, 'Cancel 1 subscription').click();
    assert.equal(await p.getByRole('dialog').locator('li').count(), 1);
    await action(p, 'Go back').click();
    await idle(p);
});

test('a second marketplace cannot confirm another tab’s pending item', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    const other = await pageFor(
        fixture('<div id="page-level-success-alert" class="a-alert-success">Cancellation confirmed</div>'),
        'https://www.amazon.ca/auto-deliveries',
    );
    await other.waitForTimeout(150);
    assert.equal(new URL(other.url()).pathname, '/auto-deliveries');
    await p.reload();
    await expectMessage(p, 'Check this subscription');
    assert.deepEqual(submissions, ['A']);
});

test('closing a tab discards missing items, new selections never inherit B', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    pages.set(p, () => grid(['C']));
    await success(p, 'A');
    await expectMessage(p, 'In progress');
    await p.close();
    const later = await pageFor(grid(['B', 'C']));
    await later.locator(batchButton).waitFor();
    await later.waitForTimeout(150);
    assert.deepEqual(submissions, ['A']);
    await later.locator('#card-C').locator(itemButton).click();
    await submitted(later, 'C');
    await success(later, 'C');
    await expectMessage(later, 'Cancellation complete');
    assert.deepEqual(submissions, ['A', 'C']);
});

test('inactive, unrelated and bare success pages never start anything', async () => {
    const p = await pageFor(grid(['A', 'B']), listUrl + '?listFilter=inactive');
    await idle(p);
    assert.equal(await p.locator(itemButton).count(), 0);
    pages.set(p, () => fixture('<div>Shopping</div>'));
    await p.goto(origin + '/dp/mock-product');
    await p.evaluate(() =>
        document.body.insertAdjacentHTML(
            'beforeend',
            '<div id="mysContainer"><div class="subscription-filters-row-thick"></div></div>',
        ),
    );
    await idle(p);
    await p.goto(origin + '/fmc/everyday-essentials-sns?snsActionCompleted=cancelSubscription&subscriptionId=A');
    await idle(p);
    assert.equal(await panel(p).count(), 0);
});

test('a hub review shows the loaded products, expires after use and never reopens on reload', async () => {
    const p = await pageFor((url) => (url.search ? detail(['A', 'B']) : hub()), origin + '/auto-deliveries');
    await p.locator(deliveryButton).click();
    await p.getByRole('dialog').getByText(products.A).waitFor();
    await p.getByRole('dialog').getByText(products.B).waitFor();
    assert.equal(p.url(), origin + detailPath);
    assert.deepEqual(submissions, []);
    await p.keyboard.press('Escape');
    await p.reload();
    await p.locator(deliveryButton).waitFor();
    assert.equal(await p.getByRole('dialog').count(), 0);
    await idle(p);
});

test('a new card arriving during confirmation is excluded', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await p.locator(batchButton).click();
    await p.getByRole('dialog').waitFor();
    await p.evaluate(() => window.addCard('C'));
    assert.equal(await p.getByRole('dialog').locator('li').count(), 2);
    pages.set(p, () => grid(['A', 'B', 'C']));
    await action(p, 'Cancel 2 subscriptions').click();
    await submitted(p, 'A');
    await success(p, 'A');
    await submitted(p, 'B');
    await success(p, 'B');
    await expectMessage(p, 'Cancellation complete');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('a replacement item while confirming requires a new selection', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await p.locator(batchButton).click();
    await p.getByRole('dialog').waitFor();
    await p.locator('#card-A').evaluate((el) => {
        el.dataset.editUrl = '/auto-deliveries/ajax/editSubscription?subscriptionId=C';
    });
    await action(p, 'Cancel 2 subscriptions').click();
    await panel(p)
        .getByText(/controls changed/)
        .waitFor();
    await idle(p);
});

test('stop while waiting for a dialog aborts delayed work and clears the session', async () => {
    const p = await pageFor(grid(['A', 'B'], { silent: true }));
    await approve(p);
    await expectMessage(p, 'In progress');
    await action(p, 'Stop cancelling').click();
    await expectMessage(p, 'Cancellation stopped');
    await p.evaluate(() => window.edit('A'));
    await idle(p);
    await p.reload();
    await p.locator(batchButton).waitFor();
    assert.equal(await panel(p).count(), 0);
    await idle(p);
});

test('stop during submission prevents the next request, even after the result arrives', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await action(p, 'Minimize progress').click();
    await action(p, 'Expand progress').click();
    await action(p, 'Stop cancelling').click();
    await expectMessage(p, 'Cancellation stopped');
    await p.evaluate(() => window.confirmed('A'));
    await p.reload();
    await p.locator(batchButton).waitFor();
    assert.deepEqual(submissions, ['A']);
    assert.equal(await panel(p).count(), 0);
});

test('skip after an ambiguous failure is never counted as confirmed', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="a-alert-error">Failed</div>'));
    await action(p, 'Skip').click();
    await submitted(p, 'B');
    await success(p, 'B');
    await expectMessage(p, 'Batch finished');
    await expectMessage(p, '1 of 2 confirmed · 1 unverified');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('an old unchanged banner never confirms a new request; an in-place update may', async () => {
    const p = await pageFor(grid(['A', 'B'], { initial: "window.banner('Cancellation confirmed')" }));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => document.body.append(document.createElement('article')));
    await p.waitForTimeout(150);
    assert.deepEqual(submissions, ['A']);
    await p.evaluate(() => {
        document.querySelector('#page-level-success-alert').textContent =
            'You have cancelled your subscription to House blend coffee beans';
    });
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('a different product named in the confirmation pauses the batch', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => window.confirmed('B'));
    await expectMessage(p, 'Check this subscription');
    assert.deepEqual(submissions, ['A']);
});

test('a cancellation-specific landing page supports legacy redirects with no ID', async () => {
    const p = await pageFor((url) =>
        url.pathname === listPath
            ? grid(['A', 'B'])
            : fixture(
                  '<div id="page-level-success-alert" class="a-alert-success">Your subscription has been cancelled.</div>',
              ),
    );
    await approve(p);
    await submitted(p, 'A');
    await p.goto(origin + '/fmc/everyday-essentials-sns?snsActionCompleted=cancelSubscription');
    await p.waitForURL(listUrl);
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('synthetic clicks from page scripts cannot authorize an operation', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await p.locator(itemButton).first().waitFor();
    await p
        .locator(itemButton)
        .first()
        .evaluate((el) => el.click());
    await p.locator(batchButton).evaluate((el) => el.click());
    await idle(p);
    assert.equal(await p.getByRole('dialog').count(), 0);
});

test('newly inserted grids work on Subscribe & Save, with late header and attribute-only updates', async () => {
    const p = await pageFor(fixture(''));
    await p.evaluate(() => {
        document.body.innerHTML = '<div id="subscriptionsDesktopGridLayout"></div>';
        window.addCard('A');
    });
    await p.locator(itemButton).waitFor();
    await p.evaluate(() =>
        document.body.insertAdjacentHTML(
            'afterbegin',
            '<div id="subscriptions-desktop-section-heading"><div id="cardHeader"></div></div>',
        ),
    );
    await p.locator(batchButton).waitFor();
    await p.locator('#card-A').evaluate((el) => {
        el.hidden = true;
    });
    await p.locator(batchButton).waitFor({ state: 'detached' });
    await p.locator('#card-A').evaluate((el) => {
        el.hidden = false;
    });
    await p.locator(batchButton).waitFor();
    await idle(p);
});

test('keyboard review can be dismissed and fits narrow screens', async () => {
    const p = await pageFor(grid(Object.keys(products)));
    await p.setViewportSize({ width: 360, height: 600 });
    await p.locator(batchButton).press('Enter');
    const dialog = p.getByRole('dialog');
    await dialog.waitFor();
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.equal(await dialog.locator('li').count(), 7);
    await p.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await idle(p);
});

test('a page cannot authorize a batch by closing the review with its own return value', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await p.locator(batchButton).click();
    await p.getByRole('dialog').evaluate((dialog) => dialog.close('confirmed'));
    await p.locator(batchButton + ':enabled').waitFor();
    await idle(p);
});

test('stopping after submission distinguishes an unverified request from an untouched one', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await action(p, 'Stop cancelling').click();
    await expectMessage(p, '0 of 2 confirmed · 1 unverified · 1 left');
    assert.equal(await panel(p).locator('li.unverified').count(), 1);
    assert.equal(await panel(p).locator('li.waiting').count(), 1);
    assert.deepEqual(submissions, ['A']);
});

const account = (label) => grid(['A', 'B'], { extra: `<div id="nav-link-accountList-nav-line-1">${label}</div>` });
test('a different account label stops progress without retaining the visible name', async () => {
    const p = await pageFor(account('Test greeting'));
    await approve(p);
    await submitted(p, 'A');
    const service = await worker();
    const data = await service.evaluate(() => chrome.storage.session.get());
    assert.ok(data.cancellationSession.accountTag);
    assert.ok(!JSON.stringify(data).includes('Test greeting'));
    pages.set(p, () => account('Changed greeting'));
    await success(p, 'A');
    await panel(p)
        .getByText(/account appears to have changed/)
        .waitFor();
    assert.deepEqual(await service.evaluate(() => chrome.storage.session.get()), {});
    assert.deepEqual(submissions, ['A']);
});

test('named cancellation evidence can confirm a fresh landing without URL parameters', async () => {
    const p = await pageFor((url) =>
        url.pathname === listPath ? grid(['A', 'B']) : fixture('', {}, "window.confirmed('A');"),
    );
    await approve(p);
    await submitted(p, 'A');
    await p.goto(origin + '/auto-deliveries/success');
    await p.waitForURL(listUrl);
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('ordinary cancellation headings and manual actions cannot advance an unresolved request', async () => {
    const p = await pageFor(grid(['A', 'B'], { extra: '<button id="manual">Update order</button>' }));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => window.banner('Cancellation confirmed'));
    await p.waitForTimeout(100);
    await p.locator('#manual').click();
    await expectMessage(p, 'Check this subscription');
    await p.evaluate(() => window.confirmed('A'));
    await p.waitForTimeout(100);
    assert.deepEqual(submissions, ['A']);
});

test('cloning an entire rendered card restores exactly one working button', async () => {
    const p = await pageFor(grid(['A']));
    await p.locator(itemButton).waitFor();
    await p.locator('#card-A').evaluate((card) => {
        const clone = card.cloneNode(true);
        clone.addEventListener('click', () => window.edit('A'));
        card.replaceWith(clone);
    });
    await action(p, 'Cancel 1 subscription').waitFor();
    assert.equal(await p.locator(itemButton).count(), 1);
    await p.locator(itemButton).click();
    await submitted(p, 'A');
    assert.deepEqual(submissions, ['A']);
});

test('a lone Skip delivery button is never treated as an edit trigger', async () => {
    const p = await pageFor(detail(['A']).replace('Edit A', 'Skip delivery'), origin + detailPath);
    await idle(p);
    assert.equal(await p.locator(itemButton).count(), 0);
    assert.equal(await p.locator(deliveryButton).count(), 0);
});

test('duplicate detail mappings halt discovery without a partial batch', async () => {
    const p = await pageFor(detail(['A', 'B'], { dialogId: 'A' }), origin + detailPath);
    await approve(p, deliveryButton);
    await panel(p)
        .getByText(/details don’t match/)
        .waitFor();
    await idle(p);
});

test('returning to a previously visited delivery by history does not start a second batch', async () => {
    const p = await pageFor((url) => (url.search ? detail(['A']) : hub()), origin + '/auto-deliveries');
    await p.locator(deliveryButton).click();
    await p.getByRole('dialog').waitFor();
    await p.goBack();
    await p.locator(deliveryButton).waitFor();
    await p.goForward();
    await p.locator(deliveryButton).waitFor();
    await idle(p);
    assert.equal(await p.getByRole('dialog').count(), 0);
});

test('conflicting trigger data and card IDs do not expose a cancellation', async () => {
    const p = await pageFor(legacy(['A']).replace('<span onclick=', '<span data-subscription-id="B" onclick='));
    await idle(p);
    assert.equal(await p.locator(itemButton).count(), 0);
});

test('a late action panel is awaited before clicking the cancellation link', async () => {
    const p = await pageFor(
        grid(['A'], {
            initial: `
        const original = window.edit;
        window.edit=(id)=>{
            original(id);
            const area=document.querySelector('.subActionContent');
            const parent=area.parentElement;
            area.remove();
            setTimeout(()=>parent.append(area),100);
        };
    `,
        }),
    );
    await p.locator(itemButton).click();
    await submitted(p, 'A');
    assert.deepEqual(submissions, ['A']);
});

for (const [locale, storefront, question, back, retry] of [
    ['en-GB', 'co.uk', 'Cancel 2 subscriptions?', 'Go back', 'Retry'],
    ['de-DE', 'de', '2 Spar-Abos kündigen?', 'Zurück', 'Erneut versuchen'],
    ['es-ES', 'es', '¿Cancelar 2 suscripciones?', 'Volver', 'Reintentar'],
    ['fr-CA', 'ca', 'Résilier 2 abonnements ?', 'Retour', 'Réessayer'],
    ['it-IT', 'it', 'Annullare 2 iscrizioni?', 'Indietro', 'Riprova'],
    ['ja-JP', 'co.jp', '定期おトク便を2件解約しますか？', '戻る', '再試行'],
]) {
    test(`review, progress and recovery fit on a narrow ${locale} page`, async () => {
        const p = await pageFor(
            grid(['A', 'B']).replace('lang="en"', `lang="${locale}"`),
            `https://www.amazon.${storefront}${listPath}`,
        );
        await p.setViewportSize({ width: 320, height: 530 });
        await p.locator(batchButton).press('Enter');
        const dialog = p.getByRole('dialog', { name: question });
        await dialog.waitFor();
        assert.ok(await action(p, back).evaluate((el) => el.matches(':focus')));
        assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
        await dialog.locator('button.danger').click();
        await submitted(p, 'A');
        assert.ok(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth));
        await p.evaluate(() =>
            document.body.insertAdjacentHTML('beforeend', '<div class="a-alert-error">Failed</div>'),
        );
        await action(p, retry).waitFor();
        assert.ok(await panel(p).evaluate((el) => el.scrollWidth <= el.clientWidth));
        await action(p, retry).click();
        await p.getByRole('dialog').waitFor();
        assert.ok(await p.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth));
        await action(p, back).click();
        assert.deepEqual(submissions, ['A']);
    });
}

test('a subset stays fixed through list reloads and only checked items are submitted', async () => {
    const p = await pageFor(grid(['A', 'B', 'C']));
    await p.locator(batchButton).click();
    const dialog = p.getByRole('dialog');
    const all = dialog.getByRole('checkbox', { name: 'Select all' });
    await all.uncheck();
    assert.ok(await dialog.locator('button.danger').isDisabled());
    await dialog.getByRole('checkbox', { name: products.A }).check();
    await dialog.getByRole('checkbox', { name: products.C }).check();
    assert.ok(await all.evaluate((el) => el.indeterminate));
    await dialog.getByRole('button', { name: 'Cancel 2 subscriptions' }).click();
    await submitted(p, 'A');
    await success(p, 'A');
    await submitted(p, 'C');
    await success(p, 'C');
    await expectMessage(p, '2 of 2 confirmed');
    assert.deepEqual(submissions, ['A', 'C']);
});

test('deselecting a delivery item also excludes it from discovery', async () => {
    const p = await pageFor(detail(['A', 'B'], { noClose: true }), origin + detailPath);
    await p.locator(deliveryButton).click();
    const dialog = p.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: products.A }).press('Space');
    await dialog.getByRole('button', { name: 'Cancel 1 subscription' }).click();
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['B']);
});

test('a different product under a reused ID on return stops the next submission', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    pages.set(p, () =>
        grid(['B'], { initial: "document.querySelector('#card-B h3').textContent='Unexpected product'" }),
    );
    await success(p, 'A');
    await expectMessage(p, 'Check this subscription');
    assert.deepEqual(submissions, ['A']);
});

test('minimized progress survives the next page and expands on an error', async () => {
    const p = await pageFor(grid(['A', 'B']));
    await approve(p);
    await submitted(p, 'A');
    await action(p, 'Minimize progress').click();
    await success(p, 'A');
    await submitted(p, 'B');
    await expectMessage(p, '1 of 2 reviewed');
    await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="a-alert-error">Failed</div>'));
    await expectMessage(p, 'Check this subscription');
    await action(p, 'Retry').waitFor();
    assert.deepEqual(submissions, ['A', 'B']);
});

test('replacing a previous confirmation with identical markup does not count twice', async () => {
    const p = await pageFor(grid(['A', 'B'], { initial: "window.confirmed('A')" }));
    await approve(p);
    await submitted(p, 'A');
    await p.evaluate(() => window.confirmed('A'));
    await p.waitForTimeout(140);
    assert.deepEqual(submissions, ['A']);
    await p.evaluate(() => {
        document.querySelector('#page-level-success-alert').dataset.subscriptionId = 'A';
    });
    await submitted(p, 'B');
    assert.deepEqual(submissions, ['A', 'B']);
});

test('different product names sharing an ID stop the review before cancellation', async () => {
    const p = await pageFor(
        grid(['A', 'B'], { initial: "document.querySelector('#card-B').dataset.editUrl='/edit?subscriptionId=A'" }),
    );
    await p.locator(batchButton).click();
    await panel(p)
        .getByText(/controls changed/)
        .waitFor();
    await idle(p);
});
