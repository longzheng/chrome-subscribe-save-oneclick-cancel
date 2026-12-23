# Privacy policy for Amazon Subscribe & Save one-click cancel

Version 2.0.0 · 23 December 2026

This extension helps you cancel the Amazon Subscribe & Save subscriptions you choose. It works in your browser using your existing Amazon session. The developer receives no information about your account, browsing or subscriptions from the extension.

## What the extension reads

- On [supported Amazon sites](src/marketplaces.ts), it checks the current page address and looks for Subscribe & Save controls. This lets it recognize subscription pages and follow Amazon’s redirects after a cancellation.
- On relevant pages, it reads product names, subscription identifiers, delivery links and Amazon’s confirmation or error messages. It uses them to show your choices, match the right subscription and report each result.
- If Amazon displays an account greeting, it may include your name. The extension compares the greeting during a cancellation to help detect an account change. It keeps a temporary comparison value unique to that batch and does not save the greeting itself.
- While working, it notices clicks, taps and certain keys on the page so it can pause if you take over. It does not record a log of your clicks or keystrokes or read Chrome’s browsing history.

## What stays in Chrome

Chrome’s in-memory extension storage holds one cancellation at a time. This can include the selected names and subscription IDs, results, the Amazon site, a delivery page address, tab and page identifiers, the account comparison value and progress panel settings.

Closing the original tab, stopping the batch or dismissing the results clears the saved progress. Navigation and confirmation steps expire after one minute. Paused work expires after 15 minutes. The extension ignores expired progress and clears or replaces it on the next relevant operation. Restarting Chrome clears session storage. The extension does not sync this information across devices.

## What leaves your browser

The extension uses Amazon’s own pages and controls. Amazon receives the page requests and cancellation actions needed to carry out your choices. Clearing local progress cannot reverse a request Amazon already received.

The extension does not send data to the developer, advertisers or analytics services. It does not sell data, use it for advertising or make it available for human review. Its use of information from Chrome APIs follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

For questions, use the [project’s issue tracker](https://github.com/longzheng/chrome-subscribe-save-oneclick-cancel/issues). Issues are public. Please leave out names, account information, subscription IDs and personal screenshots.
