import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config.ts';

export default defineConfig({
    // A content script must import chunks from the extension, never preload them on the host page.
    build: { modulePreload: false, target: 'chrome106' },
    plugins: [crx({ manifest })],
});
