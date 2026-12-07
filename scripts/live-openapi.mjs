import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const liveSpecUrls = Object.freeze({
    alpha: 'https://api-alpha.zyno.dev/openapi.json',
    production: 'https://api.zyno.app/openapi.json'
});

export function stableReleaseVersion(tag) {
    const match = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(tag ?? '');
    if (!match) throw new Error('SDK release requires a stable version tag (vMAJOR.MINOR.PATCH)');
    return match[1];
}

export function sha256(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

export async function fetchLiveOpenApi(channel, fetcher = fetch) {
    const url = liveSpecUrls[channel];
    if (!Object.hasOwn(liveSpecUrls, channel)) throw new Error(`Unknown SDK release channel ${channel}`);
    const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Cannot fetch ${url} (HTTP ${response.status})`);
    const bytes = await response.arrayBuffer();
    return Buffer.from(bytes);
}

export async function readReleaseOpenApi(directory, manifest) {
    const archive = await readFile(join(directory, 'openapi.json.gz'));
    return verifyReleaseOpenApi(archive, manifest);
}

export function verifyReleaseOpenApi(archive, manifest) {
    if (manifest.schemaVersion !== 1 || !Object.hasOwn(liveSpecUrls, manifest.channel) || manifest.url !== liveSpecUrls[manifest.channel]) {
        throw new Error('Invalid SDK release manifest');
    }
    const raw = gunzipSync(archive);
    if (sha256(raw) !== manifest.openapiSha256) throw new Error('Archived OpenAPI checksum does not match the SDK release');
    return raw;
}

const suiteSchema = '#/components/schemas/suite.';

function normalizeReferences(value) {
    if (Array.isArray(value)) return value.map(normalizeReferences);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [
            key,
            key === '$ref' && typeof child === 'string' && child.startsWith(suiteSchema)
                ? '#/components/schemas/' + child.slice(suiteSchema.length)
                : normalizeReferences(child)
        ])
    );
}

/** Keep the Suite DTO names used by the browser SDK. */
export function suiteGatewayContract(gateway, appAllowlist) {
    if (!gateway?.openapi?.startsWith('3.') || !gateway.paths || !gateway.components?.schemas) {
        throw new Error('Expected a gateway OpenAPI 3 document');
    }
    const schemas = Object.fromEntries(
        Object.entries(gateway.components.schemas)
            .filter(([name]) => name.startsWith('suite.'))
            .map(([name, schema]) => [name.slice('suite.'.length), normalizeReferences(schema)])
    );
    if (!Object.keys(schemas).length) throw new Error('Gateway has no Suite schemas');

    const paths = {};
    for (const [path, methods] of appAllowlist) {
        for (const method of methods) {
            const operation = gateway.paths[path]?.[method];
            if (!operation) continue;
            paths[path] ??= {};
            paths[path][method] = { ...normalizeReferences(operation), security: [] };
        }
    }
    return { openapi: gateway.openapi, paths, components: { schemas } };
}
