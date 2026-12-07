import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { contractDigest, generateContracts } from '../scripts/generate-openapi.mjs';
import { fetchLiveOpenApi, liveSpecUrls, verifyReleaseOpenApi } from '../scripts/live-openapi.mjs';
import { internalAlphaVersion, prepareLiveRelease, releaseVersion } from '../scripts/prepare-live-release.mjs';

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

test('release candidate pins exact live bytes and skips documentation-only changes', async () => {
    const doc = await gatewayFixture();
    const refs = new Map([
        ['refs/heads/main', 'public-head'],
        ['refs/tags/v0.1.0', 'current-stable']
    ]);
    const args = { base: '0.1.0-alpha.1', sourceCommit: 'current-source', publicRefs: refs, internalVersions: [] };
    const first = await prepareLiveRelease({ ...args, raw: Buffer.from(JSON.stringify(doc)) });
    assert.equal(first.manifest.version, '0.1.1');
    assert.equal(first.manifest.previousPublicHead, 'public-head');
    const archived = verifyReleaseOpenApi(first.archive, first.manifest);
    assert.deepEqual(JSON.parse(archived), doc);
    doc.paths['/crm/contacts'].get.description = 'A revised description';
    const docsOnly = await prepareLiveRelease({ ...args, previousManifest: first.manifest, raw: Buffer.from(JSON.stringify(doc)) });
    assert.equal(docsOnly, undefined);
    assert.ok(await prepareLiveRelease({ ...args, previousManifest: first.manifest, raw: Buffer.from(JSON.stringify(doc)), force: true }));
    doc.paths['/crm/contacts'].get.parameters.push({ name: 'newFilter', in: 'query', schema: { type: 'string' } });
    const changed = generateContracts(JSON.stringify(doc));
    assert.notEqual(contractDigest(changed), first.manifest.contractSha256);
});

test('internal versions use pipeline IIDs and stable allocation ignores previews', () => {
    assert.equal(internalAlphaVersion('0.1.0-alpha.1', '42'), '0.1.0-alpha.42');
    assert.throws(() => internalAlphaVersion('0.1.0', undefined), /pipeline IID/);
    assert.deepEqual(releaseVersion('0.1.0-alpha.1', ['0.1.0-alpha.1'], ['0.1.0-alpha.2']), {
        version: '0.1.0',
        previousVersion: undefined
    });
    assert.deepEqual(releaseVersion('0.1.0-alpha.1', ['0.1.0'], ['0.1.1']), {
        version: '0.1.2',
        previousVersion: '0.1.0'
    });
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
