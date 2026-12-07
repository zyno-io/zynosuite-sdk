import { createHash } from 'node:crypto';
import { sdkOperationNames, sdkOperationNamesDigestInput } from './gateway-names.mjs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const readJson = async path => {
    const contents = await readFile(new URL(path, root), 'utf8');
    return JSON.parse(contents);
};
const { version } = await readJson('package.json');
const examples = [];
const gateway = await readJson('src/generated/openapi.gateway.json');
const operationNamingSource = await readFile(new URL('./gateway-names.mjs', import.meta.url));
const operationNamingSourceSha256 = createHash('sha256').update(operationNamingSource).digest('hex');
const operationNamesSha256 = createHash('sha256')
    .update(sdkOperationNamesDigestInput(sdkOperationNames(gateway)))
    .digest('hex');
for (const [audience, snapshot] of [
    ['customer-app', 'src/generated/openapi.suite.json'],
    ['integration', 'src/generated/openapi.gateway.json']
]) {
    const contract = audience === 'integration' ? gateway : await readJson(snapshot);
    const operations = new Map();
    for (const [path, methods] of Object.entries(contract.paths)) {
        for (const [method, operation] of Object.entries(methods)) {
            const operationId = operation?.operationId;
            if (!operationId) continue;
            if (operations.has(operationId)) throw new Error(`Duplicate operation ID ${operationId} in ${snapshot}`);
            operations.set(operationId, { method, path });
        }
    }
    const directory = new URL(`examples/api-reference/${audience}/`, root);
    const files = await readdir(directory);
    for (const file of files.sort()) {
        if (!file.endsWith('.ts')) continue;
        const operationId = file.slice(0, -3);
        const operation = operations.get(operationId);
        if (!operation) throw new Error(`${file} does not match a published operation in ${snapshot}`);
        const contents = await readFile(new URL(file, directory), 'utf8');
        const source = contents.trim();
        if (!source) throw new Error(`Empty SDK example ${file}`);
        examples.push({ audience, operationId, ...operation, source });
    }
}
const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(
    new URL('api-reference-examples.json', dist),
    JSON.stringify({ schemaVersion: 1, version, operationNamesSha256, operationNamingSourceSha256, examples }) + '\n'
);
