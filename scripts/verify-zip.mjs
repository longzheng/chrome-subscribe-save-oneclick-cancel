import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
export const archive = resolve(root, pkg.name + '.zip');

export function verifyZip() {
    execFileSync('unzip', ['-tq', archive]);
    const entries = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split('\n');
    const files = new Set(entries);
    assert.equal(entries.length, files.size, 'Duplicate ZIP entry');
    for (const file of files) {
        assert(!file.startsWith('/') && !file.split('/').includes('..') && !file.includes('\\'), file);
        assert(file.endsWith('/') || file === 'manifest.json' || /\.(?:js|css|png)$/.test(file), file);
        assert(!/^(?:node_modules|docs|tests)\//.test(file), file);
    }
    const manifest = JSON.parse(execFileSync('unzip', ['-p', archive, 'manifest.json'], { encoding: 'utf8' }));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, pkg.version);
    assert.equal(manifest.minimum_chrome_version, '106');
    assert.equal(manifest.host_permissions, undefined);
    assert.deepEqual(manifest.permissions, ['storage']);
    const storefronts = manifest.content_scripts.flatMap((script) => script.matches);
    assert.equal(new Set(storefronts).size, 10);
    for (const pattern of storefronts) assert(/^https:\/\/www\.amazon\.[a-z.]+\/\*$/.test(pattern), pattern);
    const scripts = manifest.content_scripts.flatMap((script) => [...script.js, ...script.css]);
    const resources = manifest.web_accessible_resources.flatMap((resource) => resource.resources);
    const worker = manifest.background.service_worker;
    const required = [worker, ...scripts, ...Object.values(manifest.icons), ...resources];
    for (const file of required) assert(files.has(file), `Missing ${file}`);
    for (const group of manifest.web_accessible_resources) {
        for (const match of group.matches) assert(storefronts.includes(match), match);
    }
    const loader = execFileSync('unzip', ['-p', archive, worker], { encoding: 'utf8' });
    const module = loader.match(/import\s*['"](?:\.\/)?([^'"]+)['"]/);
    if (module) assert(files.has(module[1]), 'Service worker module missing');
    return manifest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const manifest = verifyZip();
    console.log(`Verified extension ${manifest.version} and all manifest resources.`);
}
