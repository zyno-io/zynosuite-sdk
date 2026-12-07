import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCustomerAppClient, MemorySessionStore } from '../dist/customer-app/index.js';
import * as shared from '../dist/index.js';
import { defaultSuiteEnvironment, suiteApiBases } from '../dist/environment.js';

const options = { appKey: 'app', publishableKey: 'key', origin: 'https://example.app', runtime: 'native', store: new MemorySessionStore() };
test('auth-only App SDK has no CMS or legacy flat modules and keeps its session namespace', () => {
    const plain = createCustomerAppClient(options);
    const withCms = createCustomerAppClient({
        ...options,
        cms: { schema: { formatVersion: 1, appId: 'app', schemaDigest: 'manifest', views: { public: {}, member: {}, owned: {} } } }
    });
    assert.equal('cms' in plain, false);
    assert.equal(typeof plain.auth.restore, 'function');
    assert.equal(typeof plain.me, 'function');
    assert.equal(plain.namespace, withCms.namespace);
    assert.ok(plain.namespace.includes(new URL(suiteApiBases[defaultSuiteEnvironment]).hostname));
    const explicitEnvironment = createCustomerAppClient({ ...options, environment: defaultSuiteEnvironment });
    assert.equal(plain.namespace, explicitEnvironment.namespace);
    for (const name of ['content', 'memberContent', 'owned', 'media']) {
        assert.equal(name in withCms, false);
        assert.ok(withCms.cms[name]);
    }
    assert.equal('createClient' in shared, false);
    assert.equal('createCustomerAppClient' in shared, false);
    plain.dispose();
    withCms.dispose();
    explicitEnvironment.dispose();
});
