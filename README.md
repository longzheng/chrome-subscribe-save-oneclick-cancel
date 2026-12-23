# Amazon Subscribe & Save one-click cancel

A Chrome extension that adds cancellation controls to Amazon Subscribe & Save. End one subscription with a click or review several products together. [Release notes for 2.0.0](CHANGELOG.md)

**Cancellation ends recurring deliveries.** To miss just one delivery, use Amazon’s own skip option. Check any orders already placed separately.

![Reviewing a selection with three subscriptions checked and one left active](docs/store/screenshots/03-review.png)

_The extension running on a simulated subscriptions page. Products and account activity are fictional._

## Using the extension

1. Open **Subscribe & Save** on Amazon and make sure you’re signed in to the right account.
2. For one product, **One-click cancel** starts immediately. For multiple products, use the button above the subscriptions or on a delivery. From the deliveries hub, the extension opens that delivery first.
3. For a batch, check the names and count. Uncheck anything you want to keep. **Select all** also lets you clear the list. Confirm once, or choose **Go back** or press Escape to leave without cancelling.
4. Keep the original tab open. The extension works through the chosen products one at a time and returns to **Subscriptions** after each confirmation. You can minimize the [progress panel](docs/store/screenshots/04-progress.png).

The review covers eligible products already loaded in that list or delivery. More products may appear if you scroll or switch pages. Products loaded after the review opens stay out of the batch. On some delivery pages the extension opens each selected product’s edit dialog to identify it before sending any cancellation.

## If a cancellation pauses

Check the affected subscription on Amazon. A request may have reached Amazon even if the extension hasn’t received a clear answer.

| Control   | What happens                                                                                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Retry** | Checks the current product again and attempts cancellation. If the last request may have been sent, retry only after verifying the subscription is still active. |
| **Skip**  | Moves on to the next selected product. An uncertain result stays **Unverified**. This control leaves Amazon’s delivery schedule alone.                           |
| **Stop**  | Prevents further cancellations. A request Amazon already received may still complete.                                                                            |

The summary separates confirmed cancellations, skipped items and unverified requests. Closing the tab discards the batch. Reloading an unresolved request pauses it. A copied link cannot start a cancellation. If the account changes or the session expires, review your subscriptions and start a new selection.

## Install

[Chrome Web Store listing](https://chromewebstore.google.com/detail/amazon-subscribe-save-one/lmhmoofhakpnlfighmgfkoonfkbjjgfh) · Chrome 106 or newer

To try a local build, extract the release ZIP or run `pnpm run build` after installing dependencies. Visit `chrome://extensions/`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json` (the `dist/` folder for a source build). Use one copy at a time. Reload open Amazon tabs after an update.

## Compatibility and privacy

Read the [privacy policy](PRIVACY.md) for details on what the extension reads, what stays in Chrome and what Amazon receives.

The [marketplace list](src/marketplaces.ts) includes Amazon in Australia, Canada, France, Germany, India, Italy, Japan, Spain, the UK and the US. Controls follow the page language in English, French, German, Italian, Japanese and Spanish, with English as the fallback. The extension recognizes the legacy desktop layouts, the newer subscriptions grid, the deliveries hub and delivery details. Amazon varies layouts and wording by account and region. Unrecognized controls or results can stop the process.

The extension runs a small page check on these Amazon sites to catch regional confirmation redirects. It loads the controls on relevant pages. It uses the `storage` permission for one temporary job in Chrome’s extension session storage. The job includes the tab, document, storefront, product names, subscription IDs, progress and, briefly, a delivery destination. When Amazon shows an account greeting, the extension compares a per-job digest of it to detect changes. It doesn’t save the greeting. This check cannot distinguish accounts with the same greeting.

Navigation and confirmation handoffs expire after one minute. Paused work expires after 15 minutes. Expired state is ignored and cleared or replaced on the next relevant operation. Stop, dismissal or closing the owning tab clears the job. The extension uses Amazon’s own controls and has no analytics, external reporting service or cloud sync.

## Development

Use Node.js 24, pnpm 11.22.0 and the `zip` and `unzip` command-line utilities. The extension version comes from `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build-zip
pnpm exec playwright install --no-shell chromium
pnpm run test:browser
```

- `pnpm run dev` starts Vite for development. `pnpm run format` formats the source.
- `pnpm run build-zip` rebuilds `dist/`, writes `chrome-subscribe-save-oneclick-cancel.zip` and checks the archive. `pnpm run verify-zip` repeats the package checks.
- The browser suite extracts that ZIP into a temporary profile. It intercepts page requests and uses [local fixtures](tests/fixtures.mjs) with fake products. It exercises old and new layouts, multiple tabs, recovery, selection and localized controls. It never needs Amazon credentials. These checks cannot establish compatibility with every live storefront.
- The [build workflow](.github/workflows/build.yml) runs the checks before uploading the tested ZIP. See the [store listing and artwork](docs/chrome-web-store.md) for screenshots, promotional images and instructions for recreating the icons and screenshots.
