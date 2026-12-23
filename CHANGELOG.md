# Release notes

## 2.0.0

This release brings the cancellation fixes and redesigned interface together.

### Choose what to cancel

- **One-click cancel** still starts immediately for an individual product.
- Review a list or delivery before cancelling multiple subscriptions. Uncheck products to keep them, or clear the selection and pick just the ones you want. The count updates as you choose.
- A delivery opened from the hub shows its products before you confirm. Saved or shared delivery links cannot authorize cancellation.
- On Amazon Australia, the extension recognizes delivery cards that open through the product title. It checks the name in Amazon’s details window before using the subscription ID.
- Follow progress in a panel you can minimize. Updated controls include keyboard focus, product-specific accessible names, reduced-motion support and six interface languages.
- Look for the new orange parcel icon in Chrome and on the review and progress panels.

### Stay in control

- One tab handles one batch at a time. The extension checks the product, dialog, cancellation form and result before advancing.
- Amazon Australia’s confirmation can include a full stop in the highlighted product name. The extension now recognizes that confirmation and continues to the next subscription.
- Missing products, conflicting details, errors and unclear confirmations pause the batch. **Retry**, **Skip** or **Stop** after checking the affected subscription. Confirmed, skipped and unverified results appear separately.
- Only the products you reviewed can enter a batch. Buttons and counts follow changes to loaded cards.
- Ordinary shopping pages skip loading the cancellation interface. There are no new API permissions.

### Upgrading from 1.x

Chrome 106 or newer is required. Reload open Amazon tabs after updating. Version 2 discards unfinished work from version 1. Check your active subscriptions before starting a new batch. A cancellation already received by Amazon may still complete.

### For contributors

The build takes its version from `package.json`. Dependency updates, frozen installs, type checking and browser tests against the packaged ZIP are part of the same release.
