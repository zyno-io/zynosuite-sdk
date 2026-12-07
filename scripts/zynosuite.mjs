#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { lstat, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { createIntegrationClient } from '../dist/integration/index.js';
import { defaultSuiteEnvironment } from '../dist/environment.js';
import { generateModels } from './generate-models.mjs';

const authBases = {
    production: 'https://auth.api.zyno.app',
    alpha: 'https://auth.api-alpha.zyno.dev'
};
const exportPermission = 'core.exportSdkSchemas';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const help = `Usage: zynosuite schema export <app-id> [options]

Download a ZynoSuite app's CMS and CRM schema as JSON.

  --output <file>      JSON destination (default: app-schema.json)
  --types <file>       Also generate TypeScript models at this path
  --environment <env>  production or alpha
  --api-key-env <name> Read a tenant admin API key from this environment variable
  --help               Show this help

Without --api-key-env, open the sign-in link and enter the displayed code.
Existing output files are replaced after a successful export.`;

export async function exportSchema(
    args,
    { fetcher = fetch, env = process.env, report = message => process.stderr.write(message + '\n'), sleep = wait, signal } = {}
) {
    const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
            output: { type: 'string', default: 'app-schema.json' },
            types: { type: 'string' },
            environment: { type: 'string', default: defaultSuiteEnvironment },
            'api-key-env': { type: 'string' },
            help: { type: 'boolean', short: 'h' }
        }
    });
    if (values.help || !args.length) {
        report(help);
        return;
    }
    const [command, action, appId] = positionals;
    if (command !== 'schema' || action !== 'export' || positionals.length !== 3 || !uuid.test(appId))
        throw new Error('Pass the SDK app ID as a UUID. Run zynosuite schema export --help for usage.');
    const environment = values.environment;
    if (!Object.hasOwn(authBases, environment)) throw new Error('Choose production or alpha with --environment.');
    const output = resolve(values.output);
    const types = values.types === undefined ? undefined : resolve(values.types);
    if (output === types) throw new Error('Choose different paths for the schema JSON and TypeScript models.');

    let token;
    const authRequest = async (action, data, { cleanup = false, jwt } = {}) => {
        const timeout = AbortSignal.timeout(cleanup ? 2_000 : 15_000);
        const requestSignal = signal && !cleanup ? AbortSignal.any([signal, timeout]) : timeout;
        let response;
        try {
            response = await fetcher(authBases[environment] + '/identity/scoped-tokens/' + action, {
                method: 'POST',
                headers: {
                    accept: 'application/json',
                    ...(data === undefined ? {} : { 'content-type': 'application/json' }),
                    ...(jwt ? { authorization: 'Bearer ' + jwt } : {})
                },
                body: data === undefined ? undefined : JSON.stringify(data),
                credentials: 'omit',
                redirect: 'error',
                signal: requestSignal
            });
        } catch {
            throw new Error('Could not reach ZynoAuth during CLI sign-in.');
        }
        if (!response.ok) throw new Error(`ZynoAuth could not complete CLI sign-in (HTTP ${response.status}).`);
        if (!cleanup)
            return response.json().catch(() => {
                throw new Error('ZynoAuth returned an invalid CLI sign-in response.');
            });
        await response.body?.cancel();
    };
    try {
        let auth;
        if (values['api-key-env'] !== undefined) {
            const name = values['api-key-env'];
            if (!/^[a-z_][a-z0-9_]*$/i.test(name) || !Object.hasOwn(env, name) || !env[name])
                throw new Error('Set the environment variable named by --api-key-env to a tenant admin API key.');
            auth = { type: 'api-key', getKey: () => env[name] };
        } else {
            token = await signIn(authRequest, report, sleep, signal);
            auth = { type: 'access-token', getToken: () => token.jwt, tenantId: token.tenantId };
        }

        const client = createIntegrationClient({ auth, environment, fetch: fetcher });
        const manifest = await client.api.sdk.schemaManifest.export({ path: { appId }, signal });
        if (typeof manifest?.appId !== 'string' || manifest.appId.toLowerCase() !== appId.toLowerCase())
            throw new Error('ZynoSuite returned a schema for a different app.');
        const generated = generateModels(manifest);
        const artifacts = [{ path: output, content: JSON.stringify(manifest, null, 2) + '\n' }];
        if (types) artifacts.push({ path: types, content: generated });
        await writeArtifacts(artifacts, signal);
        for (const artifact of artifacts) report(`Wrote ${artifact.path}`);
    } finally {
        if (token) await authRequest('revoke', undefined, { cleanup: true, jwt: token.jwt }).catch(() => {});
    }
}

async function signIn(request, report, sleep, signal) {
    const start = await request('device/start', {
        description: 'ZynoSuite CLI schema export',
        permissionKeys: [exportPermission],
        renewable: false
    });
    if (!/^zdc_[A-Za-z0-9_-]{43}$/.test(start?.deviceCode)) throw new Error('ZynoAuth returned an invalid device code.');
    const { deviceCode } = start;
    let finished = false;
    try {
        const verification = URL.parse(typeof start.verificationUri === 'string' ? start.verificationUri : '');
        const deadline = typeof start.expiresAt === 'number' ? start.expiresAt : Date.now() + start.expiresIn * 1000;
        if (
            !/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(start.userCode) ||
            verification?.protocol !== 'https:' ||
            verification.username ||
            verification.password ||
            verification.hash ||
            !validInterval(start.interval) ||
            !Number.isFinite(deadline) ||
            deadline <= Date.now() ||
            deadline > Date.now() + 60 * 60 * 1000
        )
            throw new Error('ZynoAuth returned an invalid CLI sign-in response.');

        report(`Open ${verification.href} and enter ${start.userCode}. Choose the tenant that has this SDK app.`);
        let interval = start.interval;
        while (true) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error('The sign-in code expired. Run the command again to get a new code.');
            await sleep(Math.min(remaining, interval * 1000), undefined, { signal });
            if (Date.now() >= deadline) throw new Error('The sign-in code expired. Run the command again to get a new code.');
            const result = await request('device/poll', { deviceCode });
            switch (result?.status) {
                case 'approved': {
                    const token = result.credential;
                    if (
                        !token ||
                        typeof token.jwt !== 'string' ||
                        token.jwt.length > 8192 ||
                        !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token.jwt) ||
                        !uuid.test(token.tenantId) ||
                        !Number.isFinite(token.expiresAt) ||
                        token.expiresAt <= Date.now() ||
                        token.renewalToken ||
                        token.permissionKeys?.length !== 1 ||
                        token.permissionKeys[0] !== exportPermission
                    )
                        throw new Error('ZynoAuth did not grant the CLI schema export permission.');
                    finished = true;
                    return token;
                }
                case 'denied':
                    throw new Error('Sign-in was denied. Ask a tenant administrator for the Export SDK App Schemas permission.');
                case 'expired':
                    throw new Error('The sign-in code expired. Run the command again to get a new code.');
                case 'slow_down':
                    interval = validInterval(result.interval) ? Math.max(interval, result.interval) : Math.min(interval + 5, 300);
                    break;
                case 'pending':
                    if (validInterval(result.interval)) interval = Math.max(interval, result.interval);
                    break;
                default:
                    throw new Error('ZynoAuth returned an invalid CLI sign-in response.');
            }
        }
    } finally {
        if (!finished) await request('device/cancel', { deviceCode }, { cleanup: true }).catch(() => {});
    }
}

function validInterval(value) {
    return typeof value === 'number' && value >= 1 && value <= 300;
}

async function writeArtifacts(artifacts, signal) {
    const outputs = artifacts.map(artifact => ({ ...artifact, temporary: `${artifact.path}.${randomUUID()}.tmp` }));
    try {
        for (const { path, temporary, content } of outputs) {
            signal?.throwIfAborted();
            const current = await lstat(path).catch(error => {
                if (error.code !== 'ENOENT') throw error;
            });
            if (current && !current.isFile()) throw new Error(`Choose a regular file for ${path}.`);
            await writeFile(temporary, content, { flag: 'wx', mode: current ? current.mode & 0o777 : 0o600 });
        }
        signal?.throwIfAborted();
        for (const { temporary, path } of outputs) await rename(temporary, path);
    } finally {
        await Promise.all(outputs.map(({ temporary }) => rm(temporary, { force: true })));
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    const controller = new AbortController();
    const interrupt = () => controller.abort();
    process.once('SIGINT', interrupt);
    try {
        await exportSchema(process.argv.slice(2), { signal: controller.signal });
    } catch (error) {
        const message =
            error.status === 404
                ? 'SDK app not found. Check the app ID and tenant.'
                : error.status === 401 || error.status === 403
                  ? 'ZynoSuite denied the export. Check the credential, tenant and schema export permission.'
                  : error.message;
        process.stderr.write(controller.signal.aborted ? 'Schema export cancelled.\n' : `${message}\n`);
        process.exitCode = controller.signal.aborted ? 130 : 1;
    } finally {
        process.removeListener('SIGINT', interrupt);
    }
}
