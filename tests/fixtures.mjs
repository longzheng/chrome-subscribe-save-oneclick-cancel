// These artificial pages run in a fresh, offline Chromium profile. All form events are intercepted.
export const origin = 'https://www.amazon.com.au';
export const listPath = '/auto-deliveries/subscriptionList';
export const listUrl = origin + listPath;
export const detailPath = '/auto-deliveries/manage?deliveryDate=2026-12-23';
export const itemButton = 'button[data-oneclick-control="item"]';
export const batchButton = 'button[data-oneclick-control="list"]';
export const deliveryButton = 'button[data-oneclick-control="delivery"]';

export const products = {
    A: 'House blend coffee beans',
    B: 'Extra soft baby wipes',
    C: 'Everyday mint toothpaste',
    D: 'Dishwasher tablets',
    E: 'Oat milk',
    F: 'Chamomile tea',
    G: 'Gentle hand wash',
};

function simulate(names) {
    const choices = window.options;
    window.submitted = [];
    window.banner = (text, id) => {
        const alert = document.createElement('div');
        alert.id = 'page-level-success-alert';
        alert.className = 'a-alert-success';
        if (id) alert.dataset.subscriptionId = id;
        const heading = document.createElement('h4');
        heading.innerText = text;
        alert.append(heading);
        document.querySelector('#page-level-success-alert')?.remove();
        document.body.prepend(alert);
    };
    window.edit = (id) => {
        const modal = document.createElement('div');
        modal.className = 'a-popover-modal';
        modal.setAttribute('aria-hidden', 'false');
        const actual = choices.dialogId || id;
        modal.innerHTML =
            '<div class="editSubscriptionContent">' +
            (choices.noClose ? '' : '<button type="button" class="a-button-close">Close</button>') +
            (choices.productHeading ? `<div class="productInformation"><a><h2>${names[actual]}</h2></a></div>` : '') +
            '<a class="t-action-type-CANCEL">Cancel subscription</a><div class="subActionContent"></div></div>';
        modal.querySelector('.a-button-close')?.addEventListener('click', () => modal.remove());
        const cancel = modal.querySelector('a.t-action-type-CANCEL');
        cancel.href = choices.hashLink
            ? '#cancel'
            : '/auto-deliveries/ajax/cancelSubscription?subscriptionId=' + actual;
        cancel.addEventListener('click', (event) => {
            event.preventDefault();
            const form = document.createElement('form');
            const target = choices.formId || actual;
            form.action =
                (choices.path || '/auto-deliveries/ajax/cancelSubscriptionAction') + '?subscriptionId=' + target;
            form.innerHTML = '<button type="submit">Confirm cancellation</button>';
            form.addEventListener('submit', (submit) => {
                submit.preventDefault();
                window.submitted.push(target);
                console.log('fixture-submit ' + target);
                modal.remove();
                if (choices.autoSuccess) window.confirmed(target);
            });
            modal.querySelector('.subActionContent').append(form);
        });
        document.body.append(modal);
    };
    window.confirmed = (id) => {
        window.banner('Cancellation confirmed');
        const text = document.createElement('div');
        text.className = 'a-alert-content';
        text.textContent = 'You have cancelled your subscription to ';
        const title = document.createElement('strong');
        // Amazon AU puts the sentence's final full stop inside the bold product name.
        title.textContent = (names[id] || id) + '.';
        text.append(title);
        document.querySelector('#page-level-success-alert').append(text);
    };
    window.addCard = (id) => {
        const container = document.querySelector('#subscriptionsDesktopGridLayout');
        const card = document.createElement('article');
        card.dataset.mixOperations = 'editSubscriptionModalHandler';
        card.dataset.editUrl = '/auto-deliveries/ajax/editSubscription?subscriptionId=' + id;
        card.id = 'card-' + id;
        card.innerHTML = '<h3></h3><p>Every 2 months</p>';
        card.querySelector('h3').textContent = names[id] || id;
        card.addEventListener('click', () => {
            if (!choices.silent)
                window.edit(new URL(card.dataset.editUrl, location.href).searchParams.get('subscriptionId'));
        });
        container.append(card);
    };
}

export function fixture(html, options = {}, script = '') {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Subscription fixture</title>
        <style>
        body { font: 14px/1.4 system-ui; margin: 0; background: #f7f8f9; color: #172b36; }
        main { max-width: 960px; margin: 32px auto; padding: 16px; }
        #cardHeader { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; }
        #subscriptionsDesktopGridLayout { display: grid; grid-template-columns: repeat(auto-fit,minmax(210px,1fr)); gap: 16px; }
        article, .hub-delivery-card, .subscription-card, [data-testid="desktop-subscription-tile"] {
            padding: 20px; border: 1px solid #dde2e5; border-radius: 14px; background: #fff; }
        h3 { margin: 0; font-size: 15px; } p { color: #546873; }
        </style></head><body><main>${html}</main>
        <script>window.options=${JSON.stringify(options)};(${simulate.toString()})(${JSON.stringify(products)});${script}</script></body></html>`;
}

export function grid(ids, options = {}) {
    const html =
        '<div id="subscriptions-desktop-section-heading"><div id="cardHeader"><h1>Subscriptions</h1></div></div>' +
        '<div id="subscriptionsDesktopGridLayout"></div>' +
        (options.extra || '');
    return fixture(html, options, `${JSON.stringify(ids)}.forEach(window.addCard);` + (options.initial || ''));
}

export function oldCards(ids) {
    return ids
        .map(
            (id) => `<div class="subscription-card" data-subscription-id="${id}"><h3>${products[id]}</h3>
        <div class="subscription-image-container"><span onclick="edit('${id}')">Edit</span></div></div>`,
        )
        .join('');
}

export function legacy(ids, delivery = false, options = {}) {
    return fixture(
        delivery
            ? `<div id="mydContainer"><div class="delivery-card"><div class="delivery-information-container"></div>${oldCards(ids)}</div></div>`
            : `<div id="mysContainer"><div class="subscription-filters-row-thick"></div>${oldCards(ids)}</div>`,
        options,
    );
}

export function hub() {
    return fixture(
        `<div data-mix-operations="cardClickHandler" data-manageurl="${detailPath}"><div class="hub-delivery-card"><h3>23 December</h3></div></div>`,
    );
}

export function detail(ids, options = {}) {
    const tiles = ids
        .map(
            (id) =>
                `<div data-testid="desktop-subscription-tile"><h3>${products[id]}</h3><button onclick="edit('${id}')">Edit ${id}</button></div>`,
        )
        .join('');
    return fixture(
        `<div data-testid="desktop-delivery-list">${tiles}</div><div data-testid="smx-render-complete-card"></div>`,
        options,
    );
}

// The Australian desktop layout gives the image and the product details the same
// accessible name. The separate Skip button only appears on some deliveries.
export function titleButtonDelivery(ids, { withSkip = true, ...options } = {}) {
    const tiles = ids
        .map(
            (id) => `<div><div data-testid="desktop-subscription-tile">
                <button aria-label="${products[id]}" onclick="throw Error('Unexpected image click')"><img alt=""></button>
                <div>
                    <button aria-label="${products[id]}" onclick="edit('${id}')">
                        <span data-testid="product-title">${products[id]}</span>
                        <span data-testid="product-qty-frequency">Every 2 months</span>
                        <span data-testid="product-price-row">$12.34</span>
                    </button>
                    ${withSkip ? `<button data-testid="product-skip-button" onclick="throw Error('Unexpected skip')">Skip</button>` : ''}
                </div>
            </div></div>`,
        )
        .join('');
    return fixture(
        `<div data-testid="desktop-delivery-list" style="display:grid;grid-template-columns:repeat(3, 192px);gap:16px">
        ${tiles}</div><div data-testid="smx-render-complete-card"></div>`,
        { productHeading: true, ...options },
    );
}
