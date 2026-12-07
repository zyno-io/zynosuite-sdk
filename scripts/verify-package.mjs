import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';

import { defaultSuiteEnvironment } from '../dist/environment.js';
import { internalRegistry, publicRegistry } from './registries.mjs';

const root = new URL('../', import.meta.url);
const source = await readFile(new URL('package.json', root), 'utf8');
const pkg = JSON.parse(source);
assert.equal(pkg.name, '@zyno-io/zynosuite-sdk');
assert.equal(defaultSuiteEnvironment, pkg.version.includes('-alpha.') ? 'alpha' : 'production');
assert.equal(pkg.license, 'MIT');
assert.equal(pkg.repository.url, 'git+https://github.com/zyno-io/zynosuite-sdk.git');
if (pkg.publishConfig.registry === internalRegistry) {
    assert.equal(pkg.publishConfig.access, 'restricted');
    assert.match(pkg.version, /-alpha\.[1-9]\d*$/);
} else {
    assert.equal(pkg.publishConfig.access, 'public');
    assert.equal(pkg.publishConfig.registry, publicRegistry);
}
assert.deepEqual(pkg.exports['.'], { types: './dist/index.d.ts', import: './dist/index.js' });
assert.deepEqual(pkg.exports['./customer-app'], { types: './dist/customer-app/index.d.ts', import: './dist/customer-app/index.js' });
assert.deepEqual(pkg.exports['./integration'], { types: './dist/integration/index.d.ts', import: './dist/integration/index.js' });
assert.deepEqual(pkg.files, ['dist', 'scripts/gateway-names.mjs', 'scripts/generate-models.mjs', 'scripts/zynosuite.mjs', 'README.md', 'LICENSE']);
assert.deepEqual(Object.keys(pkg.dependencies), ['@noble/hashes']);
for (const path of [
    'dist/index.js',
    'dist/index.d.ts',
    'dist/customer-app/index.js',
    'dist/customer-app/index.d.ts',
    'dist/integration/index.js',
    'dist/integration/index.d.ts',
    'scripts/gateway-names.mjs',
    'README.md',
    'LICENSE'
])
    await access(new URL(path, root), constants.R_OK);
for (const name of ['zynosuite', 'zynosuite-models']) {
    const bin = new URL(pkg.bin[name], root);
    await access(bin, constants.R_OK | constants.X_OK);
    const executable = await readFile(bin, 'utf8');
    assert.ok(executable.startsWith('#!/usr/bin/env node\n'));
}
console.log('Verified standalone package metadata, entry points, and schema CLI executables.');
