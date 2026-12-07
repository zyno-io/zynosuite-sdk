import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gatewayOperations, gatewaySecurity } from './gateway-contract.mjs';
import { fetchLiveOpenApi, readReleaseOpenApi, sha256, suiteGatewayContract } from './live-openapi.mjs';

// Only exact reviewed operations enter the browser package. New endpoints require review.
export const operationAllowlist = new Map([
    ['/sdk/auth/configuration', ['get']],
    ['/sdk/auth/sessions', ['post']],
    ['/sdk/auth/sessions/current', ['get']],
    ['/sdk/auth/password', ['post', 'put']],
    ['/sdk/auth/challenges', ['post']],
    ['/sdk/auth/challenges/verify', ['post']],
    ['/sdk/auth/registration/complete', ['post']],
    ['/sdk/auth/password-recovery', ['post']],
    ['/sdk/auth/exchange', ['post']],
    ['/sdk/auth/enrollment/complete', ['post']],
    ['/sdk/auth/login-email/complete', ['put']],
    ['/sdk/auth/logout', ['post']],
    ['/sdk/v1/crm/me', ['get', 'put']],
    ['/sdk/v1/crm/me/preferences', ['get', 'put']],
    ['/sdk/v1/crm/me/custom-fields', ['get', 'put']],
    ['/sdk/v1/crm/me/addresses', ['get', 'post']],
    ['/sdk/v1/crm/me/addresses/{id}', ['put', 'delete']],
    ['/sdk/v1/crm/me/addresses/{id}/primary', ['put']],
    ['/sdk/v1/crm/me/emails', ['get', 'post']],
    ['/sdk/v1/crm/me/emails/{id}', ['put', 'delete']],
    ['/sdk/v1/crm/me/emails/{id}/primary', ['put']],
    ['/sdk/v1/crm/me/phones', ['get', 'post']],
    ['/sdk/v1/crm/me/phones/{id}', ['put', 'delete']],
    ['/sdk/v1/crm/me/phones/{id}/primary', ['put']],
    ['/sdk/me', ['get']],
    ['/sdk/cms/uploads', ['post']],
    ['/sdk/cms/uploads/{uploadId}/commit', ['post']],
    ['/sdk/cms/media/{uploadId}/url', ['get']],
    ['/sdk/v1/public/content/{key}', ['get']],
    ['/sdk/v1/public/content/{key}/by-slug/{slug}', ['get']],
    ['/sdk/v1/public/content/{key}/{id}', ['get']],
    ['/sdk/v1/public/content/{key}/{entryId}/media', ['get']],
    ['/sdk/v1/member/content/{key}', ['get']],
    ['/sdk/v1/member/content/{key}/by-slug/{slug}', ['get']],
    ['/sdk/v1/member/content/{key}/{id}', ['get']],
    ['/sdk/v1/owned/{key}', ['get', 'post']],
    ['/sdk/v1/owned/{key}/{id}', ['get', 'put', 'delete']],
    ['/sdk/v1/owned/{key}/{id}/children/{childKey}/batch', ['post']]
]);
const expectedOperationIds = {
    'GET /sdk/v1/crm/me': 'getSdkCrmMeGet',
    'PUT /sdk/v1/crm/me': 'putSdkCrmMeUpdate',
    'GET /sdk/v1/crm/me/preferences': 'getSdkCrmMePreferences',
    'PUT /sdk/v1/crm/me/preferences': 'putSdkCrmMeUpdatePreferences',
    'GET /sdk/v1/crm/me/custom-fields': 'getSdkCrmMeCustomFields',
    'PUT /sdk/v1/crm/me/custom-fields': 'putSdkCrmMeUpdateCustomFields',
    'GET /sdk/v1/crm/me/addresses': 'getSdkCrmMeAddresses',
    'POST /sdk/v1/crm/me/addresses': 'postSdkCrmMeCreateAddress',
    'PUT /sdk/v1/crm/me/addresses/{id}': 'putSdkCrmMeUpdateAddress',
    'DELETE /sdk/v1/crm/me/addresses/{id}': 'deleteSdkCrmMeRemoveAddress',
    'PUT /sdk/v1/crm/me/addresses/{id}/primary': 'putSdkCrmMePrimaryAddress',
    'GET /sdk/v1/crm/me/emails': 'getSdkCrmMeEmails',
    'POST /sdk/v1/crm/me/emails': 'postSdkCrmMeCreateEmail',
    'PUT /sdk/v1/crm/me/emails/{id}': 'putSdkCrmMeUpdateEmail',
    'DELETE /sdk/v1/crm/me/emails/{id}': 'deleteSdkCrmMeRemoveEmail',
    'PUT /sdk/v1/crm/me/emails/{id}/primary': 'putSdkCrmMePrimaryEmail',
    'GET /sdk/v1/crm/me/phones': 'getSdkCrmMePhones',
    'POST /sdk/v1/crm/me/phones': 'postSdkCrmMeCreatePhone',
    'PUT /sdk/v1/crm/me/phones/{id}': 'putSdkCrmMeUpdatePhone',
    'DELETE /sdk/v1/crm/me/phones/{id}': 'deleteSdkCrmMeRemovePhone',
    'PUT /sdk/v1/crm/me/phones/{id}/primary': 'putSdkCrmMePrimaryPhone',
    'GET /sdk/auth/configuration': 'getSdkPublicAuthConfiguration',
    'POST /sdk/auth/sessions': 'postSdkPublicAuthInitialize',
    'GET /sdk/auth/sessions/current': 'getSdkPublicAuthCurrent',
    'POST /sdk/auth/password': 'postSdkPublicAuthPassword',
    'PUT /sdk/auth/password': 'putSdkPublicAuthReplacePassword',
    'POST /sdk/auth/challenges': 'postSdkPublicAuthChallenge',
    'POST /sdk/auth/challenges/verify': 'postSdkPublicAuthVerify',
    'POST /sdk/auth/registration/complete': 'postSdkPublicAuthRegister',
    'POST /sdk/auth/password-recovery': 'postSdkPublicAuthRecover',
    'POST /sdk/auth/exchange': 'postSdkPublicAuthExchange',
    'POST /sdk/auth/enrollment/complete': 'postSdkPublicAuthEnroll',
    'PUT /sdk/auth/login-email/complete': 'putSdkPublicAuthLoginEmail',
    'POST /sdk/auth/logout': 'postSdkPublicAuthLogout',
    'GET /sdk/me': 'getSdkMe',
    'POST /sdk/cms/uploads': 'postSdkMediaCreateUpload',
    'POST /sdk/cms/uploads/{uploadId}/commit': 'postSdkMediaCommit',
    'GET /sdk/cms/media/{uploadId}/url': 'getSdkMediaUrl',
    'GET /sdk/v1/public/content/{key}': 'getSdkPublicBrowseV1List',
    'GET /sdk/v1/public/content/{key}/by-slug/{slug}': 'getSdkPublicBrowseV1Slug',
    'GET /sdk/v1/public/content/{key}/{id}': 'getSdkPublicBrowseV1Get',
    'GET /sdk/v1/member/content/{key}': 'getSdkMemberBrowseV1List',
    'GET /sdk/v1/member/content/{key}/by-slug/{slug}': 'getSdkMemberBrowseV1Slug',
    'GET /sdk/v1/member/content/{key}/{id}': 'getSdkMemberBrowseV1Get',
    'GET /sdk/v1/owned/{key}': 'getSdkOwnedV1Sync',
    'POST /sdk/v1/owned/{key}': 'postSdkOwnedV1Create',
    'GET /sdk/v1/owned/{key}/{id}': 'getSdkOwnedV1Get',
    'PUT /sdk/v1/owned/{key}/{id}': 'putSdkOwnedV1Replace',
    'DELETE /sdk/v1/owned/{key}/{id}': 'deleteSdkOwnedV1Remove',
    'POST /sdk/v1/owned/{key}/{id}/children/{childKey}/batch': 'postSdkOwnedV1Batch',
    'GET /sdk/v1/public/content/{key}/{entryId}/media': 'getSdkPublicMediaV1Resolve'
};
export function selectPublicContract(spec) {
    return selectContract(spec, operationAllowlist, expectedOperationIds, 'ZynoSuite public SDK protocol');
}
function selectContract(spec, allowlist, expectedIds, title) {
    const paths = {},
        schemas = {},
        pending = [];
    const visit = value => {
        if (!value || typeof value !== 'object') return;
        if (value.$ref) {
            if (!value.$ref.startsWith('#/components/schemas/')) throw new Error(`Unsupported external/component reference: ${value.$ref}`);
            pending.push(value.$ref.slice('#/components/schemas/'.length));
        }
        for (const child of Object.values(value)) visit(child);
    };
    const ids = new Set();
    for (const [path, methods] of allowlist) {
        for (const method of methods) {
            const operation = structuredClone(spec.paths?.[path]?.[method]);
            if (!operation) continue; // Server slices can land independently; check --complete before release.
            if (operation.operationId !== expectedIds[`${method.toUpperCase()} ${path}`])
                throw new Error(`Unreviewed operationId for ${method} ${path}`);
            if (ids.has(operation.operationId)) throw new Error('Duplicate operationId');
            ids.add(operation.operationId);
            paths[path] ??= {};
            paths[path][method] = operation;
            visit(operation);
        }
    }
    while (pending.length) {
        const key = pending.shift();
        if (Object.hasOwn(schemas, key)) continue;
        const schema = spec.components?.schemas?.[key];
        if (!schema) throw new Error(`Unresolved schema: ${key}`);
        schemas[key] = schema;
        visit(schema);
    }
    const securitySchemes = {};
    for (const methods of Object.values(paths))
        for (const operation of Object.values(methods)) {
            const security = operation.security ?? spec.security;
            if (security !== undefined) operation.security = security;
            for (const requirement of security ?? [])
                for (const name of Object.keys(requirement)) {
                    const scheme = spec.components?.securitySchemes?.[name];
                    if (!scheme) throw new Error(`Undefined security scheme: ${name}`);
                    securitySchemes[name] = scheme;
                }
        }
    const components = { schemas };
    if (Object.keys(securitySchemes).length) components.securitySchemes = securitySchemes;
    return { openapi: spec.openapi, info: { title, version: '1' }, paths, components };
}
export function emitTypes(spec, { documentation = true, gateway = false } = {}) {
    const describe = description => (documentation ? jsdoc(description) : '');
    const schemas = spec.components?.schemas ?? {};
    const names = new Map();
    const used = new Set();
    for (const key of Object.keys(schemas).sort()) {
        const identifier = key.replace(/[^a-zA-Z0-9_$]/g, '_').replace(/^(?=[0-9])/, '_');
        if (used.has(identifier)) throw new Error(`Schema identifier collision: ${key}`);
        used.add(identifier);
        names.set(key, identifier);
    }
    const emit = (schema, qualified = false) => {
        if (schema === true || schema === undefined) return 'unknown';
        if (schema === false) return 'never';
        if (schema.$ref) {
            const key = schema.$ref.slice('#/components/schemas/'.length).replaceAll('~1', '/').replaceAll('~0', '~'),
                name = names.get(key);
            if (!name) throw new Error(`Unresolved schema: ${key}`);
            const rest = { ...schema };
            delete rest.$ref;
            return Object.keys(rest).some(k => !['description', 'title'].includes(k))
                ? `(${qualified ? `DTO.${name}` : name} & ${emit(rest, qualified)})`
                : qualified
                  ? `DTO.${name}`
                  : name;
        }
        if (schema.const !== undefined) return JSON.stringify(schema.const);
        if (schema.enum) return schema.enum.length ? schema.enum.map(v => JSON.stringify(v)).join(' | ') : 'never';
        for (const keyword of ['oneOf', 'anyOf', 'allOf']) {
            if (schema[keyword]) return `(${schema[keyword].map(item => emit(item, qualified)).join(keyword === 'allOf' ? ' & ' : ' | ')})`;
        }
        if (Array.isArray(schema.type)) return `(${schema.type.map(type => emit({ ...schema, type }, qualified)).join(' | ')})`;
        let result;
        switch (schema.type) {
            case 'null':
                result = 'null';
                break;
            case 'string':
                result = schema.format === 'binary' ? 'Blob' : 'string';
                break;
            case 'number':
            case 'integer':
                result = 'number';
                break;
            case 'boolean':
                result = 'boolean';
                break;
            case 'array':
                result = `Array<${emit(schema.items, qualified)}>`;
                break;
            case 'object':
            case undefined: {
                if (!schema.properties && !schema.additionalProperties && schema.type === undefined) return 'unknown';
                const required = new Set(schema.required ?? []);
                const props = Object.entries(schema.properties ?? {}).map(
                    ([key, child]) =>
                        `${describe(child.description)}${JSON.stringify(key)}${required.has(key) ? '' : '?'}: ${emit(child, qualified)};`
                );
                result = `{ ${props.join(' ')} }`;
                if (schema.additionalProperties) {
                    const extra = emit(schema.additionalProperties, qualified);
                    if (!props.length) result = `{ [key: string]: ${extra} }`;
                    else if (schema.additionalProperties === true) result = `(${result} & { [key: string]: unknown })`;
                    else
                        result = `(${result} & { [key: string]: ${extra} | ${Object.values(schema.properties)
                            .map(child => emit(child, qualified))
                            .join(' | ')} | undefined })`;
                }
                break;
            }
            default:
                throw new Error(`Unsupported schema type ${schema.type}`);
        }
        return schema.nullable ? `(${result} | null)` : result;
    };
    let types = '// Generated from Suite OpenAPI. Do not edit.\n';
    for (const [key, name] of names) types += `${describe(schemas[key].description)}export type ${name} = ${emit(schemas[key])};\n`;
    let operations = '// Generated from Suite OpenAPI. Do not edit.\nimport type * as DTO from "./types.js";\n';
    if (gateway) operations += 'import type { OperationMetadata } from "../../integration/transport.js";\n';
    operations += 'export interface Operations {\n';
    let runtime = gateway ? 'export const operations: Record<keyof Operations, OperationMetadata> = {\n' : 'export const operations = {\n';
    const qualified = schema => emit(schema, true);
    const entries = gateway
        ? gatewayOperations(spec)
        : Object.entries(spec.paths).flatMap(([path, methods]) =>
              Object.entries(methods).map(([method, operation]) => ({ path, method, operation }))
          );
    const methodTree = new Map();
    for (const { path, method, operation: op, segments } of entries) {
        const content = op.requestBody?.content ?? {};
        const body = (content['multipart/form-data'] ?? content['application/json'])?.schema;
        if (!gateway && op.requestBody && !body) throw new Error(`Unsupported request media for ${op.operationId}`);
        const successes = Object.entries(op.responses ?? {}).filter(
            ([status, response]) =>
                /^2(?:\d\d|XX)$/.test(status) || (gateway && status === 'default' && Object.keys(response.content ?? {}).length > 0)
        );
        if (!successes.length && !gateway) throw new Error(`No explicit success response for ${op.operationId}`);
        const responseTypes = [],
            mediaTypes = new Set();
        for (const [, response] of successes) {
            const media = Object.entries(response.content ?? {});
            if (!media.length) {
                responseTypes.push('void');
                continue;
            }
            for (const [type, value] of media) {
                mediaTypes.add(type);
                responseTypes.push(isJson(type) ? qualified(value.schema) : 'Response');
            }
        }
        const errors = Object.entries(op.responses ?? {})
            .filter(([status]) => /^[45]\d\d$/.test(status))
            .flatMap(([, response]) =>
                response.content?.['application/json']?.schema ? [qualified(response.content['application/json'].schema)] : []
            );
        const parameters = op.parameters ?? [];
        if (gateway) {
            const renderBody = () => {
                const types = Object.entries(content).map(([media, value]) => {
                    if (isJson(media)) return qualified(value.schema);
                    if (media === 'multipart/form-data') return `${qualified(value.schema)} | FormData`;
                    if (media === 'application/x-www-form-urlencoded') return 'URLSearchParams';
                    if (media.startsWith('text/')) return 'string';
                    return 'Blob | ArrayBuffer';
                });
                return [...new Set(types)].join(' | ') || 'never';
            };
            const input = ['path', 'query', 'header'].flatMap(kind => {
                const fields = parameters.filter(p => p.in === kind);
                if (!fields.length) return [];
                const type = fields.map(p => `${JSON.stringify(p.name)}${p.required ? '' : '?'}: ${qualified(p.schema)};`).join(' ');
                return [`${kind === 'header' ? 'headers' : kind}${fields.some(p => p.required) ? '' : '?'}: { ${type} };`];
            });
            if (op.requestBody) input.push(`body${op.requestBody.required ? '' : '?'}: ${renderBody()};`);
            const requestMedia = Object.keys(content);
            if (requestMedia.length > 1) input.push(`contentType?: ${requestMedia.map(type => JSON.stringify(type)).join(' | ')};`);
            operations += `${JSON.stringify(op.operationId)}: { input: { ${input.join(' ')} }; response: ${[...new Set(responseTypes)].join(' | ') || 'Response'}; };\n`;
            const namespace = segments.slice(0, -1);
            const name = segments.at(-1);
            const metadata = {
                sdkNamespace: namespace,
                sdkName: name,
                method: method.toUpperCase(),
                path,
                requestMedia,
                fileFields: fileFields(content['multipart/form-data']?.schema, schemas),
                responses: Object.fromEntries(successes.map(([status, response]) => [status, Object.keys(response.content ?? {})])),
                headers: parameters.filter(p => p.in === 'header').map(p => p.name.toLowerCase()),
                ...gatewaySecurity(spec, op.security)
            };
            runtime += `[${JSON.stringify(op.operationId)}]: ${JSON.stringify(metadata)},\n`;
            let node = methodTree;
            for (const segment of namespace) {
                if (!node.has(segment)) node.set(segment, new Map());
                node = node.get(segment);
            }
            const required = parameters.some(p => ['path', 'query', 'header'].includes(p.in) && p.required) || op.requestBody?.required;
            const id = JSON.stringify(op.operationId);
            const description = [op.summary, op.description].filter(Boolean).join('\n\n');
            node.set(
                name,
                `${describe(description)}readonly ${JSON.stringify(name)}: (input${required ? '' : '?'}: Operations[${id}]['input'] & { signal?: AbortSignal }) => Promise<Operations[${id}]['response']>;`
            );
            continue;
        }
        const paramType = kind =>
            `{ ${parameters
                .filter(p => p.in === kind)
                .map(p => `${JSON.stringify(p.name)}${p.required ? '' : '?'}: ${qualified(p.schema)};`)
                .join(' ')} }`;
        operations += `${describe([op.summary, op.description].filter(Boolean).join('\n\n'))}${JSON.stringify(op.operationId)}: { body: ${body ? qualified(body) : 'never'}; response: ${[...new Set(responseTypes)].join(' | ')}; error: ${[...new Set(errors)].join(' | ') || 'never'}; path: ${paramType('path')}; query: ${paramType('query')}; headers: ${paramType('header')}; };\n`;
        runtime += `${JSON.stringify(op.operationId)}: { method: ${JSON.stringify(method.toUpperCase())}, path: ${JSON.stringify(path)}, multipart: ${Boolean(content['multipart/form-data'])}, fileFields: ${JSON.stringify(fileFields(body, schemas))}, successStatuses: ${JSON.stringify(successes.map(([status]) => Number(status)))}, credentialModes: ${JSON.stringify(
            [
                ...new Set(
                    (op.security ?? []).flatMap(requirement =>
                        Object.keys(requirement)
                            .map(name => spec.components?.securitySchemes?.[name]?.scheme)
                            .filter(Boolean)
                            .map(scheme => (scheme === 'basic' ? 'api-key' : scheme === 'bearer' ? 'access-token' : 'unsupported'))
                    )
                )
            ]
        )}, responseMedia: ${JSON.stringify([...mediaTypes])} },\n`;
    }
    operations += '}\n' + runtime + (gateway ? '};\n' : '} as const;\n');
    if (gateway) {
        const renderMembers = members =>
            [...members]
                .map(([name, value]) => (value instanceof Map ? `readonly ${JSON.stringify(name)}: {\n${renderMembers(value)}\n};` : value))
                .join('\n');
        const groupMembers = [];
        for (const [group, members] of methodTree) {
            const type = `Integration${group[0].toUpperCase() + group.slice(1)}Operations`;
            operations += `interface ${type} {\n${renderMembers(members)}\n}\n`;
            groupMembers.push(`readonly ${JSON.stringify(group)}: ${type};`);
        }
        operations += '/** Published gateway operations, grouped by module and resource. */\n';
        operations += `export interface IntegrationApi {\n${groupMembers.join('\n')}\n}\n`;
    }
    return { types, operations };
}

function isJson(media) {
    return media === 'application/json' || media.endsWith('+json');
}
function fileFields(body, schemas) {
    const resolved = body?.$ref ? schemas[body.$ref.split('/').at(-1)] : body;
    const binary = (schema, seen = new Set()) => {
        if (!schema || typeof schema !== 'object') return false;
        if (schema.$ref) {
            if (seen.has(schema.$ref)) return false;
            seen.add(schema.$ref);
            return binary(schemas[schema.$ref.split('/').at(-1)], seen);
        }
        return (
            schema.format === 'binary' ||
            binary(schema.items, seen) ||
            ['oneOf', 'anyOf', 'allOf'].some(key => schema[key]?.some(item => binary(item, new Set(seen))))
        );
    };
    return Object.entries(resolved?.properties ?? {})
        .filter(([, schema]) => binary(schema))
        .map(([key]) => key);
}
function jsdoc(description) {
    if (!description) return '';
    return '/** ' + String(description).replaceAll('*/', '* /').split('\n').join('\n * ') + ' */\n';
}
const root = dirname(dirname(fileURLToPath(import.meta.url)));

export function generateContracts(raw) {
    const gateway = JSON.parse(raw);
    const app = selectPublicContract(suiteGatewayContract(gateway, operationAllowlist));
    for (const [path, methods] of operationAllowlist) {
        for (const method of methods) if (!app.paths[path]?.[method]) throw new Error(`Required App SDK operation absent: ${method} ${path}`);
    }
    return { app, gateway };
}

export function contractDigest(contracts) {
    const code = [emitTypes(contracts.app, { documentation: false }), emitTypes(contracts.gateway, { documentation: false, gateway: true })];
    return sha256(JSON.stringify(code));
}

const outputs = [
    ['app', 'openapi.suite.json', 'src/generated'],
    ['gateway', 'openapi.gateway.json', 'src/generated/gateway']
];

export async function writeContracts(contracts, channel) {
    for (const [key, snapshot, directory] of outputs) {
        const spec = contracts[key];
        const generated = emitTypes(spec, { gateway: key === 'gateway' });
        const out = resolve(root, directory);
        await mkdir(out, { recursive: true });
        await writeFile(resolve(out, 'types.ts'), generated.types);
        await writeFile(resolve(out, 'operations.ts'), generated.operations);
        await writeFile(resolve(root, 'src/generated', snapshot), JSON.stringify(spec, null, 2) + '\n');
    }
    await writeFile(resolve(root, 'src/generated/environment.ts'), `export const defaultSuiteEnvironment = ${JSON.stringify(channel)} as const;\n`);
}

async function main() {
    const args = process.argv.slice(2);
    const archived = args.includes('--archived');
    const input = archived ? undefined : (args.find(arg => !arg.startsWith('--')) ?? process.env.SDK_OPENAPI_INPUT);
    const archive = process.env.SDK_OPENAPI_ARCHIVE ?? resolve(root, 'release');
    const pkgSource = await readFile(resolve(root, 'package.json'), 'utf8');
    const { version } = JSON.parse(pkgSource);
    const channel = version.includes('-alpha.') ? 'alpha' : 'production';
    if (args.includes('--if-missing')) {
        const present = await Promise.all(
            [
                ...outputs.flatMap(([, snapshot, directory]) => [
                    resolve(root, 'src/generated', snapshot),
                    resolve(root, directory, 'operations.ts'),
                    resolve(root, directory, 'types.ts')
                ]),
                resolve(root, 'src/generated/environment.ts')
            ].map(path =>
                access(path).then(
                    () => true,
                    () => false
                )
            )
        );
        if (present.every(Boolean)) return;
    }

    let manifest;
    let raw;
    if (input) raw = await readFile(resolve(input));
    else {
        const manifestSource = await readFile(resolve(archive, 'manifest.json'), 'utf8').catch(error => {
            if (error.code !== 'ENOENT' || archived || process.env.SDK_OPENAPI_ARCHIVE) throw error;
        });
        if (manifestSource) {
            manifest = JSON.parse(manifestSource);
            raw = await readReleaseOpenApi(archive, manifest);
        } else raw = await fetchLiveOpenApi(process.env.SDK_RELEASE_CHANNEL ?? channel);
    }
    const contracts = generateContracts(raw);
    if (manifest && (manifest.contractSha256 !== contractDigest(contracts) || manifest.version !== version || manifest.channel !== channel)) {
        throw new Error('Archived SDK contract does not match the release version or checksum');
    }
    await writeContracts(contracts, channel);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
