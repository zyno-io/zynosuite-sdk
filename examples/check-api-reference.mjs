import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCustomerAppClient, MemorySessionStore } from '@zyno-io/zynosuite-sdk/customer-app';
import { createIntegrationClient } from '@zyno-io/zynosuite-sdk/integration';
import { schema } from './zyno.generated.ts';

const contents = await readFile(new URL('../node_modules/@zyno-io/zynosuite-sdk/dist/api-reference-examples.json', import.meta.url), 'utf8');
const { examples, version } = JSON.parse(contents);
const metadata = await readFile(new URL('../node_modules/@zyno-io/zynosuite-sdk/package.json', import.meta.url), 'utf8');
assert.equal(version, JSON.parse(metadata).version);

const calls = [];
const fetch = async (url, init) => {
    calls.push({ path: new URL(url).pathname, method: init.method.toLowerCase() });
    return new Response(null, { status: 400 });
};
const store = new MemorySessionStore();
const app = createCustomerAppClient({
    appKey: 'example-app',
    publishableKey: 'example-key',
    cms: { schema },
    runtime: 'native',
    origin: 'https://example.test',
    maxReadRetries: 0,
    store,
    fetch
});
await store.withLock(app.namespace, async txn => {
    await txn.write({
        state: 'active',
        secret: 'example-session',
        session: {
            phase: 'authenticated',
            sdkAppId: 'example-app',
            principal: { method: 'password' },
            expiresAt: null,
            idleExpiresAt: null,
            targetCartId: null
        }
    });
});
const suite = createIntegrationClient({ auth: { type: 'api-key', getKey: () => 'example-key' }, maxReadRetries: 0, fetch });
const pathParams = { id: 'contact-id', key: 'article', slug: 'getting-started' };
assert.ok(examples.length > 0);
try {
    for (const { audience, operationId, method, path, source } of examples) {
        const fixture = new URL(`./api-reference/${audience}/${operationId}.ts`, import.meta.url);
        const fixtureSource = await readFile(fixture, 'utf8');
        assert.equal(source, fixtureSource.trim());
        const { default: run } = await import(fixture.href);
        const expectedPath = path.replaceAll(/\{([^}]+)\}/g, (_match, name) => {
            assert.ok(Object.hasOwn(pathParams, name), `Missing example path parameter ${name}`);
            return pathParams[name];
        });
        await assert.rejects(run(audience === 'customer-app' ? app : suite, pathParams.id));
        assert.deepEqual(calls.splice(0), [{ path: expectedPath, method }], operationId);
    }
} finally {
    app.dispose();
}
