import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { contractDigest, generateContracts } from '../scripts/generate-openapi.mjs';
import { fetchLiveOpenApi, liveSpecUrls, verifyReleaseOpenApi } from '../scripts/live-openapi.mjs';
import { internalAlphaVersion, prepareTaggedRelease } from '../scripts/prepare-live-release.mjs';

async function gatewayFixture() {
    const source = await readFile(new URL('../src/generated/openapi.gateway.json', import.meta.url), 'utf8');
    return JSON.parse(source);
}

test('live generation keeps the browser allowlist and includes newly published operations in the gateway', async () => {
    const doc = await gatewayFixture();
    const original = generateContracts(JSON.stringify(doc));
    doc.paths['/new-example'] = { get: { operationId: 'getNewExample', responses: { 204: {} } } };
    const { app, gateway } = generateContracts(JSON.stringify(doc));
    assert.ok(app.components.schemas.ISdkCrmProfile);
    assert.equal(app.paths['/new-example'], undefined);
    assert.equal(gateway.paths['/new-example'].get.operationId, 'getNewExample');
    assert.deepEqual(gateway.paths['/crm/contacts'].get.security, doc.paths['/crm/contacts'].get.security);
    assert.notEqual(contractDigest({ app, gateway }), contractDigest(original));
    delete doc.paths['/sdk/auth/configuration'];
    assert.throws(() => generateContracts(JSON.stringify(doc)), /Required App SDK operation absent/);
});

test('a stable tag pins the version and exact gateway bytes', async () => {
    const doc = await gatewayFixture();
    const raw = Buffer.from(JSON.stringify(doc));
    const release = prepareTaggedRelease(raw, 'v0.1.1', 'approved-source');
    assert.equal(release.manifest.version, '0.1.1');
    assert.equal(release.manifest.sourceCommit, 'approved-source');
    assert.deepEqual(verifyReleaseOpenApi(release.archive, release.manifest), raw);
    assert.throws(() => prepareTaggedRelease(raw, 'v0.1.1-alpha.1', 'approved-source'), /stable version tag/);
});

test('internal versions use pipeline IIDs', () => {
    assert.equal(internalAlphaVersion('0.1.0-alpha.1', '42'), '0.1.0-alpha.42');
    assert.throws(() => internalAlphaVersion('0.1.0', undefined), /pipeline IID/);
});

test('live fetch stays on the selected public environment and fails on HTTP errors', async () => {
    const raw = await fetchLiveOpenApi('alpha', async (url, options) => {
        assert.equal(url, liveSpecUrls.alpha);
        assert.equal(options.redirect, 'error');
        return new Response('live spec');
    });
    assert.equal(String(raw), 'live spec');
    await assert.rejects(
        fetchLiveOpenApi('production', async () => new Response(null, { status: 503 })),
        /503/
    );
});
