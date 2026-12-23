# Chrome Web Store listing for 2.0.0

## Name

Amazon Subscribe & Save one-click cancel

## Short description

Cancel Amazon Subscribe & Save subscriptions individually or in batches. Review your selection and track each result.

## Description

Manage recurring deliveries directly on Amazon Subscribe & Save.

Choose One-click cancel on a product to start immediately. For multiple subscriptions, open the review from your subscriptions list or a delivery. Check the names and uncheck any products you want to keep. Only eligible subscriptions loaded on that page appear in the review.

Cancelling ends recurring deliveries. To skip a single shipment, use Amazon’s skip option. Check orders already placed separately.

Keep the original tab open. The extension handles one subscription at a time and returns to Subscriptions after each confirmation. Follow progress in a panel you can minimize, or stop the remaining work at any time. A request Amazon has already received may still complete.

If the result is unclear, the extension pauses. Check the affected subscription before retrying, skipping it or stopping. The final summary shows which cancellations were confirmed and which still need checking.

Works with supported desktop Subscribe & Save layouts in Australia, Canada, France, Germany, India, Italy, Japan, Spain, the UK and the US. The interface is available in English, French, German, Italian, Japanese and Spanish. Amazon may vary its pages. Chrome 106 or newer is required.

The extension uses Amazon’s own controls. It keeps temporary progress in your browser, including selected product names and subscription IDs. When an account greeting is available, it uses a temporary comparison value to detect a possible account switch. No analytics or external reporting service is used.

## What’s new

Review and edit your selection, follow each result, and stop a batch without starting the next cancellation. A copied delivery link can no longer start a cancellation. Version 2 discards unfinished selections from earlier versions.

## Store artwork

![Fourteen sample products, the enlarged cancel button and the final confirmation](store/screenshots/01-overview.png)

The [overview](store/screenshots/01-overview.png) can stand alone. It pairs the start and end of an example with 14 subscriptions. A single product starts immediately. A group opens a review and needs one confirmation. The four additional screenshots show a separate example with four products, including one left active.

| Upload order | 1280 × 800 screenshot                                                  |
| ------------ | ---------------------------------------------------------------------- |
| 1            | [Overview](store/screenshots/01-overview.png)                          |
| 2            | [Cancel a single subscription](store/screenshots/02-subscriptions.png) |
| 3            | [Choose what to keep](store/screenshots/03-review.png)                 |
| 4            | [Follow each cancellation](store/screenshots/04-progress.png)          |
| 5            | [See what Amazon confirmed](store/screenshots/05-results.png)          |

| Graphic                                   | File                                         |
| ----------------------------------------- | -------------------------------------------- |
| Store icon, included in the extension ZIP | [128 × 128 PNG](../public/icon128.png)       |
| Small promotional tile                    | [440 × 280 PNG](store/promo-440x280.png)     |
| Marquee promotional tile                  | [1400 × 560 PNG](store/marquee-1400x560.png) |

### Refreshing the artwork

After [installing the development tools and Chromium](../README.md#development), run `pnpm run artwork`. This renders the four icon sizes from [the parcel design](../src/brand.svg), rebuilds the extension ZIP and captures the five screenshots. The promotional tiles are separate finished illustrations. Only the icons and the panel design ship with the extension.

The [capture script](../artwork/screenshots.mjs) runs the built extension on [simulated pages](../tests/fixtures.mjs) with fictional products in a temporary browser profile. Page requests are intercepted and no Amazon account is used. The [layout](../artwork/gallery.html) combines the captured controls and panels with captions. Check the results at 640 × 400 as system fonts can vary. See [Chrome’s image guidelines](https://developer.chrome.com/docs/webstore/images) for upload requirements.
