import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createIntegrationClient, ZynoSuiteError } from '../dist/integration/index.js';
import { sdkOperationNames } from '../scripts/gateway-names.mjs';
import { defaultSuiteEnvironment, suiteApiBases } from '../dist/environment.js';

const json = (data, status = 200, headers = {}) =>
    new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
const make = (fetch, extra = {}) =>
    createIntegrationClient({ auth: { type: 'api-key', getKey: () => 'private-key' }, fetch, maxReadRetries: 0, ...extra });
const code = value => error => error instanceof ZynoSuiteError && error.code === value;

test('Integration SDK rotates credentials per call and sends only the intended Basic auth to Suite', async () => {
    let secret = 'one';
    const calls = [];
    const client = make(
        async (url, init) => {
            calls.push({ url: new URL(url), init });
            return json([]);
        },
        { auth: { type: 'api-key', getKey: () => secret } }
    );
    await client.api.crm.contacts.list({ query: { q: 'email@example.com & other' } });
    secret = 'two';
    await client.api.crm.contacts.list();
    assert.equal(calls[0].url.origin, suiteApiBases[defaultSuiteEnvironment]);
    assert.equal(calls[0].url.searchParams.get('q'), 'email@example.com & other');
    for (let i = 0; i < 2; i++) {
        const headers = calls[i].init.headers;
        assert.equal(headers.get('authorization'), 'Basic ' + btoa('api:' + ['one', 'two'][i]));
        assert.equal(headers.get('x-zs-customer-session'), null);
        assert.equal(headers.get('x-zs-publishable-key'), null);
        assert.equal(calls[i].init.redirect, 'error');
        assert.equal(calls[i].init.credentials, 'omit');
    }
});

test('operation credentials follow the gateway and public calls use only declared headers', async () => {
    const unavailable = createIntegrationClient({ fetch: async () => assert.fail('authentication is required') });
    await assert.rejects(unavailable.api.crm.contacts.list(), code('INTEGRATION_CREDENTIAL_REQUIRED'));
    const apiKey = make(async () => assert.fail('this credential is excluded'));
    await assert.rejects(apiKey.api.auth.mobileDevices.appSignIns({ path: { product: 'suite' } }), code('INTEGRATION_CREDENTIAL_REQUIRED'));
    const bearer = createIntegrationClient({
        auth: { type: 'access-token', tenantId: 'tenant-id', getToken: () => 'staff.jwt.token' },
        fetch: async (_url, init) => {
            assert.equal(init.headers.get('authorization'), 'Bearer staff.jwt.token');
            assert.equal(init.headers.get('x-zs-tid'), 'tenant-id');
            return json([]);
        }
    });
    await bearer.api.crm.contacts.list();

    const publicClient = make(
        async (_url, init) => {
            assert.equal(init.headers.get('authorization'), null);
            assert.equal(init.headers.get('x-zs-tid'), null);
            assert.equal(init.headers.get('x-zs-publishable-key'), 'public-app-key');
            return json([]);
        },
        { auth: { type: 'api-key', getKey: () => assert.fail('public endpoint read a private credential') } }
    );
    const input = { path: { key: 'article' }, headers: { 'x-zs-publishable-key': 'public-app-key' } };
    await publicClient.api.customerApp.cms.getSdkPublicBrowseV1List(input);
    await assert.rejects(
        publicClient.api.customerApp.cms.getSdkPublicBrowseV1List({ ...input, headers: { authorization: 'private' } }),
        code('INVALID_REQUEST_HEADER')
    );
});

test('private credential providers and aborted requests fail safely before a network call', async () => {
    const client = make(async () => assert.fail('no request'), {
        auth: {
            type: 'api-key',
            getKey: () => {
                throw Error('secret private-key');
            }
        }
    });
    await assert.rejects(
        client.api.crm.contacts.list(),
        error => code('CREDENTIAL_PROVIDER_FAILED')(error) && !error.message.includes('private-key')
    );
    const abort = new AbortController();
    let release;
    const waiting = make(async () => assert.fail('no request'), {
        auth: {
            type: 'access-token',
            getToken: () =>
                new Promise(resolve => {
                    release = resolve;
                })
        }
    });
    const request = waiting.api.crm.contacts.list({ signal: abort.signal });
    abort.abort();
    release('jwt');
    await assert.rejects(request, code('ABORTED'));
});

test('writes are never replayed, reads honor bounded Retry-After, and server errors retain no response body', async () => {
    let writes = 0;
    const client = make(async () => {
        writes++;
        throw new Error('private request details');
    });
    await assert.rejects(client.api.crm.contacts.create({ body: { firstName: 'A' } }), code('NETWORK_ERROR'));
    assert.equal(writes, 1);
    let reads = 0;
    const retry = make(async () => (++reads === 1 ? json({ error: 'sensitive message' }, 429, { 'retry-after': '0' }) : json([])), {
        maxReadRetries: 1
    });
    await retry.api.crm.contacts.list();
    assert.equal(reads, 2);
    const denied = make(async () => json({ error: 'customer@example.com' }, 403));
    await assert.rejects(denied.api.crm.contacts.list(), error => code('HTTP_403')(error) && !error.message.includes('example'));
});

test('avatars use top-level file parts with lossless JSON metadata and no hand-written multipart header', async () => {
    const client = make(async (_url, init) => {
        assert.ok(init.body instanceof FormData);
        assert.equal(init.headers.get('content-type'), null);
        assert.deepEqual(JSON.parse(init.body.get('_payload')), { firstName: 'A', marketingOptOut: false, emails: [{ email: 'a@example.com' }] });
        assert.equal(await init.body.get('avatar').text(), 'image');
        return json({ id: 'id' });
    });
    await client.api.crm.contacts.update({
        path: { id: 'id' },
        body: {
            firstName: 'A',
            marketingOptOut: false,
            emails: [{ email: 'a@example.com' }],
            avatar: new Blob(['image'], { type: 'image/png' })
        }
    });
});

test('CSV exports retain Response streaming and headers', async () => {
    const client = make(
        async () =>
            new Response('name\nRiver', { headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename=contacts.csv' } })
    );
    const response = await client.api.crm.exports.postCrmContactsExportExport({ body: {} });
    assert.ok(response instanceof Response);
    assert.equal(response.headers.get('content-disposition'), 'attachment; filename=contacts.csv');
    assert.equal(await response.text(), 'name\nRiver');
});

test('file allocation, signed upload and CRM attachment never send a private credential to object storage', async () => {
    const calls = [];
    const client = make(async (url, init) => {
        calls.push({ url: String(url), init });
        if (String(url).includes('objects.example')) {
            assert.equal(new Headers(init.headers).get('authorization'), null);
            assert.equal(init.credentials, 'omit');
            assert.equal(init.redirect, 'error');
            return new Response(null, { status: 200 });
        }
        if (String(url).endsWith('/core/uploads'))
            return json({
                id: 'upload',
                uploadInfo: { url: 'https://objects.example/signed?private=signature', headers: { 'content-type': 'text/plain' } }
            });
        assert.deepEqual(JSON.parse(init.body), { name: 'note', extension: 'txt', uploadId: 'upload' });
        return json({ id: 'upload' });
    });
    await client.contactFiles.upload('contact', new Blob(['text'], { type: 'text/plain' }), { name: 'note', extension: 'txt' });
    assert.equal(calls.length, 3);
});

test('both SDK entry points stay distinct and browser use cannot load integration credentials', () => {
    globalThis.window = {};
    try {
        assert.throws(() => make(async () => json({})), code('INTEGRATION_BROWSER_UNSUPPORTED'));
    } finally {
        delete globalThis.window;
    }
    assert.throws(() => make(async () => json({}), { apiBase: 'https://user:password@example.com' }), code('INVALID_API_BASE'));
});

test('all published operations have one callable method with the documented verb and path', async () => {
    const source = await readFile(new URL('../src/generated/openapi.gateway.json', import.meta.url), 'utf8');
    const contract = JSON.parse(source);
    const verbs = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
    const methods = new Map(sdkOperationNames(contract).map(({ id, segments }) => [id, segments]));
    const clients = new Map();
    let expected;
    for (const auth of [
        { type: 'access-token', getToken: () => 'token' },
        { type: 'api-key', getKey: () => 'key' }
    ]) {
        const client = make(
            async (url, init) => {
                assert.equal(init.method, expected.method.toUpperCase());
                assert.equal(new URL(url).pathname, expected.path.replace(/\{[^}]+\}/g, 'id'));
                const { status, media } = expected;
                if (!media || init.method === 'HEAD') return new Response(null, { status });
                return new Response(media === 'application/json' ? '{}' : 'test', { status, headers: { 'content-type': media } });
            },
            { auth }
        );
        clients.set(auth.type, client);
    }
    const callablePaths = (namespace, parent = []) =>
        Object.entries(namespace).flatMap(([key, value]) => {
            const segments = [...parent, key];
            return typeof value === 'function' ? [segments.join('.')] : callablePaths(value, segments);
        });
    assert.deepEqual(callablePaths(clients.get('api-key').api).sort(), [...methods.values()].map(segments => segments.join('.')).sort());
    assert.deepEqual(methods.get('deleteCrmContactsDelete'), ['crm', 'contacts', 'delete']);
    const matched = new Set();
    for (const [path, item] of Object.entries(contract.paths)) {
        for (const [method, operation] of Object.entries(item)) {
            if (!verbs.has(method)) continue;
            const id = operation.operationId;
            const segments = methods.get(id);
            assert.ok(segments, id);
            const security = operation.security ?? contract.security ?? [];
            const client = clients.get(security.some(requirement => Object.hasOwn(requirement, 'tenantApiKey')) ? 'api-key' : 'access-token');
            const success = Object.entries(operation.responses ?? {}).find(([status]) => /^2\d\d$/.test(status));
            const fallback = operation.responses?.['2XX'] ?? operation.responses?.default;
            expected = {
                method,
                path,
                status: success ? Number(success[0]) : 200,
                media: success ? Object.keys(success[1].content ?? {})[0] : (Object.keys(fallback?.content ?? {})[0] ?? 'application/javascript')
            };
            const call = segments.reduce((namespace, key) => namespace[key], client.api);
            const result = await call({
                path: Object.fromEntries([...path.matchAll(/\{([^}]+)\}/g)].map(([, key]) => [key, 'id'])),
                ...(operation.requestBody ? { body: {} } : {})
            });
            if (result instanceof Response) await result.body?.cancel();
            matched.add(id);
        }
    }
    assert.equal(matched.size, methods.size);
    assert.ok(methods.has('getCmsTypesIndex'));
    assert.ok(methods.has('getSdkSchemaManifestExport'));
    assert.deepEqual(Object.keys(clients.get('api-key').contactFiles).sort(), ['downloadContent', 'upload']);
});

test('multipart-only endpoints and arrays of attachments follow the published media types', async () => {
    const calls = [];
    const client = make(async (_url, init) => {
        assert.equal(init.headers.get('content-type'), null);
        calls.push(init.body);
        return json({});
    });
    await client.api.talk.uploads.upload({ body: { file: new Blob(['media']) } });
    await client.api.talk.smsConversations.continueConversation({
        path: { conversationId: 'id' },
        body: { textContent: 'Message', attachments: [new Blob(['first']), new Blob(['second'])] }
    });
    assert.equal(await calls[0].get('file').text(), 'media');
    assert.deepEqual(JSON.parse(calls[1].get('_payload')), { textContent: 'Message' });
    const texts = await Promise.all(calls[1].getAll('attachments').map(file => file.text()));
    assert.deepEqual(texts, ['first', 'second']);
});

test('stream deadlines and caller abort remain active until CSV consumption ends', async () => {
    for (const mode of ['timeout', 'abort']) {
        let cancelled = false;
        const input = new AbortController();
        const client = make(
            async () =>
                new Response(
                    new ReadableStream({
                        cancel() {
                            cancelled = true;
                        }
                    }),
                    { headers: { 'content-type': 'text/csv' } }
                ),
            { timeoutMs: mode === 'timeout' ? 15 : 1000, auth: { type: 'access-token', getToken: () => 'token' } }
        );
        const response = await client.api.crm.exports.postCrmContactsExportExport({ body: {}, signal: input.signal });
        const reading = response.text();
        if (mode === 'abort') input.abort();
        await assert.rejects(reading, code(mode === 'abort' ? 'ABORTED' : 'TIMEOUT'));
        assert.equal(cancelled, true);
    }
});
test('malformed and mismatched success payloads produce sanitized errors', async () => {
    for (const response of [
        new Response('credential-private', { headers: { 'content-type': 'text/html' } }),
        new Response('{private-token', { headers: { 'content-type': 'application/json' } }),
        json({}, 201)
    ]) {
        const client = make(async () => response);
        await assert.rejects(client.api.crm.contacts.list(), error => {
            assert.equal(error.code, 'INVALID_RESPONSE');
            assert.ok(!String(error).includes('private'));
            return true;
        });
    }
});

test('a stalled credential provider cannot delay cancellation or extend the request deadline', async () => {
    const never = () => new Promise(() => {});
    const fetch = async () => assert.fail('A request without a resolved credential must not fetch');
    const client = createIntegrationClient({ auth: { type: 'api-key', getKey: never }, fetch, timeoutMs: 30 });
    const signal = new AbortController();
    const pending = client.api.crm.contacts.list({ signal: signal.signal });
    queueMicrotask(() => signal.abort());
    await assert.rejects(pending, code('ABORTED'));
    await assert.rejects(client.api.crm.contacts.list(), code('TIMEOUT'));
});
