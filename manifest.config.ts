import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };
import { marketplaces } from './src/marketplaces.ts';

export default defineManifest({
    manifest_version: 3,
    name: 'Amazon Subscribe & Save one-click cancel',
    description:
        'Cancel Amazon Subscribe & Save subscriptions individually or in batches. Review your selection and track each result.',
    version: pkg.version,
    minimum_chrome_version: '106',
    icons: {
        16: 'icon16.png',
        32: 'icon32.png',
        48: 'icon48.png',
        128: 'icon128.png',
    },
    background: {
        service_worker: 'src/background.ts',
        type: 'module',
    },
    content_scripts: [
        {
            matches: marketplaces.map((domain) => `${domain}/*`),
            js: ['src/entry.ts'],
            css: ['src/controls.css'],
        },
    ],
    permissions: ['storage'],
});
