import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCustomerAppClient, MemorySessionStore, ZynoSuiteError } from '../dist/customer-app/index.js';

const code = value => error => error instanceof ZynoSuiteError && error.code === value;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
async function client(fetch, crm) {
    const store = new MemorySessionStore();
    const sdk = createCustomerAppClient({
        appKey: 'app',
        publishableKey: 'key',
        runtime: 'native',
        origin: 'https://example.test',
        store,
        fetch,
        maxReadRetries: 0,
        ...(crm ? { crm: { schema: crm } } : {})
    });
    await store.withLock(sdk.namespace, async txn => {
        await txn.write({
            state: 'active',
            secret: 'session-secret',
            session: {
                phase: 'authenticated',
                sdkAppId: 'app',
                principal: { method: 'password' },
                expiresAt: null,
                idleExpiresAt: null,
                targetCartId: null
            }
        });
    });
    return { sdk, store };
}
const schema = {
    formatVersion: 1,
    appId: 'app',
    type: {
        key: 'contact',
        typeId: 'native-contact',
        definitionId: 'def',
        schemaDigest: 'digest',
        fields: [
            { id: 'nickname-id', alias: 'nickname', type: 'text' },
            { id: 'read-only-id', alias: 'membership', type: 'enum', options: [{ value: 'gold' }] }
        ]
    },
    writeFieldIds: ['nickname-id']
};
test('CRM-only clients use the existing persisted session with no CMS schema', async () => {
    const { sdk } = await client(async (url, init) => {
        assert.equal(new URL(url).pathname, '/sdk/v1/crm/me');
        assert.equal(init.headers.get('x-zs-customer-session'), 'session-secret');
        return json({ id: 'self', firstName: 'Ari' });
    });
    const result = await sdk.crm.me.get();
    assert.equal(result.id, 'self');
    assert.equal('cms' in sdk, false);
});
test('typed contact fields map approved aliases, retain nulls and open read enums, and send only writable IDs', async () => {
    const calls = [];
    const { sdk } = await client(async (url, init) => {
        calls.push({ url, init });
        return json({ definitionId: 'old', activeDefinitionId: 'def', revision: 4, data: { 'nickname-id': null, 'read-only-id': 'new-choice' } });
    }, schema);
    const read = await sdk.crm.me.customFields.get();
    assert.deepEqual({ ...read.data }, { nickname: null, membership: 'new-choice' });
    await sdk.crm.me.customFields.update({ definitionId: 'def', expectedRevision: 4, data: { nickname: 'AJ' } });
    assert.deepEqual(JSON.parse(calls[1].init.body), { definitionId: 'def', expectedRevision: 4, data: { 'nickname-id': 'AJ' } });
    await assert.rejects(
        sdk.crm.me.customFields.update({ definitionId: 'def', expectedRevision: 4, data: { membership: 'gold' } }),
        code('MODEL_VALIDATION_FAILED')
    );
    await assert.rejects(
        sdk.crm.me.customFields.update({ definitionId: 'stale', expectedRevision: 4, data: { nickname: 'AJ' } }),
        code('SCHEMA_CHANGED')
    );
    assert.equal(calls.length, 2);
});
test('CRM permission failures preserve login; server session revocation removes the exact saved credential', async () => {
    let status = 403;
    const { sdk, store } = await client(async () => json({ code: status === 403 ? 'CRM_ACCESS_DENIED' : 'REAUTHENTICATION_REQUIRED' }, status));
    await assert.rejects(sdk.crm.me.get(), code('CRM_ACCESS_DENIED'));
    const saved = await store.read(sdk.namespace);
    assert.ok(saved);
    status = 401;
    await assert.rejects(sdk.crm.me.get(), code('REAUTHENTICATION_REQUIRED'));
    const cleared = await store.read(sdk.namespace);
    assert.equal(cleared, null);
});
test('CRM point methods preserve identity-derived paths and request cancellation', async () => {
    const calls = [];
    const { sdk } = await client(async (url, init) => {
        calls.push({ path: new URL(url).pathname, init });
        return json({ ok: true });
    });
    await sdk.crm.me.addresses.setPrimary('a');
    await sdk.crm.me.emails.remove('e');
    await sdk.crm.me.phones.create({ phone: '+15125550123' });
    assert.deepEqual(
        calls.map(c => [c.path, c.init.method]),
        [
            ['/sdk/v1/crm/me/addresses/a/primary', 'PUT'],
            ['/sdk/v1/crm/me/emails/e', 'DELETE'],
            ['/sdk/v1/crm/me/phones', 'POST']
        ]
    );
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(sdk.crm.me.get({ signal: abort.signal }), code('REQUEST_ABORTED'));
});
