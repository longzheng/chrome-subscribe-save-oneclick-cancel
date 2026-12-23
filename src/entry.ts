// Amazon can redirect to regional recommendation pages after a cancellation. Keep the
// broad marketplace matches, but don't load the UI, watch the page or read storage while shopping.
const route = /auto-deliveries|subscribe-and-save|\bsns\b|snsActionCompleted|deliveryDate=/i;
const roots =
    '#subscriptionsDesktopGridLayout, #mysContainer, #mydContainer, .hub-delivery-card, [data-testid="desktop-delivery-list"]';
if (route.test(location.pathname + location.search) || document.querySelector(roots)) {
    void import('./content_script')
        .then(({ start }) => start())
        .catch(() => {
            console.warn('One-click cancel could not start. Reload the page to try again.');
        });
}
