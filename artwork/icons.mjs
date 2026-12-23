import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const svg = await readFile('src/brand.svg', 'base64');
const browser = await chromium.launch({ channel: 'chromium' });
try {
    const page = await browser.newPage({ offline: true });
    for (const pixels of [16, 32, 48, 128]) {
        const icon = await page.evaluate(
            async ({ source, size }) => {
                const img = new Image();
                img.src = 'data:image/svg+xml;base64,' + source;
                await img.decode();
                // Oversample the rounded edges. Chrome asks for 16px margins around a square store icon.
                const large = document.createElement('canvas');
                large.width = large.height = size * 8;
                const pad = size === 128 ? 16 * 8 : 0;
                const side = large.width - 2 * pad;
                large.getContext('2d').drawImage(img, pad, pad, side, side);
                const small = document.createElement('canvas');
                small.width = small.height = size;
                const ctx = small.getContext('2d');
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(large, 0, 0, size, size);
                return small.toDataURL().split(',')[1];
            },
            { source: svg, size: pixels },
        );
        await writeFile('public/icon' + pixels + '.png', Buffer.from(icon, 'base64'));
    }
} finally {
    await browser.close();
}
