import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { batchButton, grid, itemButton, listUrl, products } from '../tests/fixtures.mjs';

// Product IDs follow the rows of the packshot sheet. These extra names only exist for this offline demo.
Object.assign(products, {
    A: 'House blend coffee',
    C: 'Mint toothpaste',
    H: 'Extra virgin olive oil',
    I: 'Lavender shampoo',
    J: 'Corn flakes',
    K: 'Golden honey',
    L: 'Dog treats',
    M: 'Laundry detergent',
    N: 'Facial tissues',
});
const catalog = ['A', 'G', 'D', 'B', 'C', 'E', 'F', 'H', 'I', 'J', 'K', 'L', 'M', 'N'];
const positions = catalog
    .map((id, i) => {
        const x = ((i % 4) * 100) / 3;
        const y = (Math.floor(i / 4) * 100) / 3;
        return '#card-' + id + '::before {background-position:' + x + '% ' + y + '%}';
    })
    .join('');
const root = resolve('dist');
const folder = 'docs/store/screenshots';
const sheet = await readFile('artwork/products.webp', 'base64');
const style = await readFile('artwork/fixture.css', 'utf8');
const fixtureStyle = style + positions + ':root{--products:url(data:image/webp;base64,' + sheet + ')}';
const nav = '<nav><strong>Subscribe <i>&amp;</i> Save</strong>Deliveries<b>Subscriptions</b>Settings</nav>';
const flags = ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'];
await mkdir('tmp/store', { recursive: true });
await mkdir(folder, { recursive: true });

function snap(target, name) {
    return target.screenshot({ path: 'tmp/store/' + name + '.png', animations: 'disabled' });
}

async function capture(overview) {
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        headless: true,
        viewport: overview ? { width: 1110, height: 930 } : { width: 1152, height: 528 },
        deviceScaleFactor: overview ? 2 : 1,
        args: [...flags, '--disable-extensions-except=' + root, '--load-extension=' + root],
    });
    try {
        // Only serve the fixture. All other page requests, including form submissions, are blocked.
        const selected = overview ? catalog : catalog.slice(0, 3);
        const ids = overview ? [...selected] : catalog.slice(0, 4);
        await context.route(/^https?:/, async (route) => {
            const req = route.request();
            if (req.method() !== 'GET' || !req.isNavigationRequest() || req.url() !== listUrl) return route.abort();
            const body = grid(ids)
                .replace('</style>', fixtureStyle + '</style>')
                .replace('<main>', nav + '<main>');
            await route.fulfill({ body, contentType: 'text/html' });
        });
        const p = await context.newPage();
        p.setDefaultTimeout(5500);
        await p.goto(listUrl);
        const batch = p.locator(batchButton);
        const dialog = p.getByRole('dialog');
        const panel = p.locator('[data-oneclick-panel] section.surface');
        await batch.waitFor();
        assert.equal(await batch.innerText(), 'Cancel these ' + ids.length + ' subscriptions');
        assert.equal(await p.locator(itemButton).count(), ids.length);
        if (overview) {
            await p.screenshot({ path: 'tmp/store/list.png', fullPage: true, animations: 'disabled' });
            await batch.hover();
            await snap(batch, 'button');
        } else {
            await p.locator(itemButton).first().hover();
            await snap(p, '02-subscriptions');
        }
        await batch.click();
        await dialog.waitFor();
        await p.mouse.move(0, 0);
        if (!overview) {
            await dialog.getByRole('checkbox', { name: 'Extra soft baby wipes' }).uncheck();
            await p.mouse.move(0, 0);
            await snap(p, '03-review');
        }
        await dialog.locator('button.danger').click();
        for (const id of selected) {
            await p.waitForFunction((item) => window.submitted?.includes(item), id);
            if (!overview && id === selected.at(-1)) await snap(p, '04-progress');
            assert.equal(ids.shift(), id);
            await Promise.all([p.waitForEvent('load'), p.evaluate((item) => window.confirmed(item), id)]);
        }
        await panel.getByText('Cancellation complete').waitFor();
        await panel.getByText(selected.length + ' of ' + selected.length + ' confirmed').waitFor();
        assert.equal(await panel.locator('li.confirmed').count(), selected.length);
        if (overview) await p.setViewportSize({ width: 1110, height: 500 });
        await snap(overview ? panel : p, overview ? 'complete' : '05-results');
    } finally {
        await context.close();
    }
}
await capture(true);
await capture(false);

const browser = await chromium.launch({ channel: 'chromium' });
try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 800 } });
    await page.goto(pathToFileURL(resolve('artwork/gallery.html')).href);
    await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
    for (const slide of await page.locator('section').all()) {
        const name = await slide.getAttribute('id');
        assert.match(name, /^0[1-5]-[a-z]+$/);
        await slide.screenshot({ path: folder + '/' + name + '.png' });
    }
} finally {
    await browser.close();
}
