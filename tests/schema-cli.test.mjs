import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportSchema } from '../scripts/zynosuite.mjs';

const appId = '7c5afd95-3144-44c1-b825-76b79433220e';
const tenantId = '72bf6649-1f91-4a20-8e7a-810f41132a11';
const jwt = 'scoped.test.token';
const deviceCode = 'zdc_' + 'a'.repeat(43);
const paths = ['device/start', 'device/poll', 'device/cancel', 'revoke'];
const auth = action => 'https://auth.api.zyno.app/identity/scoped-tokens/' + action;
const exportUrl = `https://api.zyno.app/sdk/apps/${appId}/schema-manifest`;
const start = () => ({
    deviceCode,
    userCode: 'ABCD-EFGH',
    verificationUri: 'https://auth.zyno.app/cli/verify',
    interval: 5,
    expiresIn: 300
});
const manifestSource = await readFile(new URL('../examples/app-schema.json', import.meta.url), 'utf8');
const manifest = { ...JSON.parse(manifestSource), appId };

async function temporary(t) {
    const directory = await mkdtemp(join(tmpdir(), 'zynosuite-schema-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    return directory;
}

test('the schema command uses the sign-in code flow, exports CMS models and revokes the scoped token', async t => {
    const directory = await temporary(t);
    const output = join(directory, 'app-schema.json');
    const types = join(directory, 'zyno.generated.ts');
    const requests = [];
    const pauses = [];
    const messages = [];
    let polls = 0;
    await exportSchema(['schema', 'export', appId, '--environment', 'production', '--output', output, '--types', types], {
        report: message => messages.push(message),
        sleep: async delay => pauses.push(delay),
        fetcher: async (url, request) => {
            requests.push(String(url));
            assert.equal(request.redirect, 'error');
            assert.equal(request.credentials, 'omit');
            switch (String(url)) {
                case auth(paths[0]):
                    assert.deepEqual(JSON.parse(request.body), {
                        description: 'ZynoSuite CLI schema export',
                        permissionKeys: ['core.exportSdkSchemas'],
                        renewable: false
                    });
                    return Response.json(start());
                case auth(paths[1]):
                    assert.deepEqual(JSON.parse(request.body), { deviceCode });
                    if (++polls === 1) return Response.json({ status: 'slow_down', interval: 10 });
                    return Response.json({
                        status: 'approved',
                        credential: {
                            tenantId,
                            jwt,
                            expiresAt: Date.now() + 60_000,
                            permissionKeys: ['core.exportSdkSchemas']
                        }
                    });
                case exportUrl:
                    assert.equal(request.headers.get('authorization'), 'Bearer ' + jwt);
                    assert.equal(request.headers.get('x-zs-tid'), tenantId);
                    return Response.json(manifest);
                case auth(paths[3]):
                    assert.equal(request.headers.authorization, 'Bearer ' + jwt);
                    return Response.json({ ok: true });
                default:
                    assert.fail('An unexpected URL was used: ' + url);
            }
        }
    });
    assert.deepEqual(requests, [auth(paths[0]), auth(paths[1]), auth(paths[1]), exportUrl, auth(paths[3])]);
    assert.deepEqual(pauses, [5000, 10000]);
    assert.match(messages.join('\n'), /ABCD-EFGH/);
    assert.doesNotMatch(messages.join('\n'), /scoped\.test\.token|zdc_/);
    const schemaJson = await readFile(output, 'utf8');
    assert.deepEqual(JSON.parse(schemaJson), manifest);
    const models = await readFile(types, 'utf8');
    assert.match(models, /export const schema: GeneratedSchema<AppModels>/);
    assert.match(models, /export type public_articleRead = \{\n"title": string \| null;/);
    assert.match(models, /export type owned_favoriteWrite =/);
});

test('a denied CLI approval is cancelled without replacing the existing schema', async t => {
    const directory = await temporary(t);
    const output = join(directory, 'app-schema.json');
    await writeFile(output, 'existing schema');
    const requests = [];
    await assert.rejects(
        exportSchema(['schema', 'export', appId, '--environment', 'production', '--output', output], {
            report: () => {},
            sleep: async () => {},
            fetcher: async url => {
                requests.push(String(url));
                if (url === auth(paths[0])) return Response.json(start());
                if (url === auth(paths[1])) return Response.json({ status: 'denied' });
                if (url === auth(paths[2])) return Response.json({ ok: true });
                assert.fail('Unexpected request');
            }
        }),
        /Sign-in was denied/
    );
    assert.deepEqual(requests, paths.slice(0, 3).map(auth));
    const contents = await readFile(output, 'utf8');
    assert.equal(contents, 'existing schema');
});

test('CI can use an existing tenant admin key without starting device sign-in', async t => {
    const directory = await temporary(t);
    const output = join(directory, 'app-schema.json');
    await exportSchema(['schema', 'export', appId, '--environment', 'production', '--output', output, '--api-key-env', 'SUITE_KEY'], {
        env: { SUITE_KEY: 'private-key' },
        report: () => {},
        fetcher: async (url, request) => {
            assert.equal(String(url), exportUrl);
            assert.equal(request.headers.get('authorization'), 'Basic ' + btoa('api:private-key'));
            return Response.json(manifest);
        }
    });
    const contents = await readFile(output, 'utf8');
    assert.deepEqual(JSON.parse(contents), manifest);
});

test('an invalid TypeScript destination leaves an existing JSON export intact', async t => {
    const directory = await temporary(t);
    const output = join(directory, 'app-schema.json');
    await writeFile(output, 'existing schema');
    await assert.rejects(
        exportSchema(
            ['schema', 'export', appId, '--output', output, '--types', join(directory, 'missing', 'models.ts'), '--api-key-env', 'SUITE_KEY'],
            {
                env: { SUITE_KEY: 'private-key' },
                report: () => {},
                fetcher: async () => Response.json(manifest)
            }
        ),
        { code: 'ENOENT' }
    );
    const schema = await readFile(output, 'utf8');
    assert.equal(schema, 'existing schema');
});
