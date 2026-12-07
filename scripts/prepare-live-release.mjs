import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { contractDigest, generateContracts } from './generate-openapi.mjs';
import { fetchLiveOpenApi, liveSpecUrls, sha256, stableReleaseVersion } from './live-openapi.mjs';
import { internalRegistry } from './registries.mjs';

export const releaseArchive = '.working/release';
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.([1-9]\d*))?$/;

export function internalAlphaVersion(base, pipelineIid) {
    const version = versionPattern.exec(base)?.[0].split('-', 1)[0];
    if (!version || !/^[1-9]\d*$/.test(pipelineIid ?? '')) throw new Error('Invalid SDK base version or CI pipeline IID');
    return `${version}-alpha.${pipelineIid}`;
}

function prepareCandidate(input, { version, channel, sourceCommit }) {
    const contracts = generateContracts(input);
    return {
        archive: gzipSync(input),
        manifest: {
            schemaVersion: 1,
            version,
            channel,
            url: liveSpecUrls[channel],
            sourceCommit,
            openapiSha256: sha256(input),
            contractSha256: contractDigest(contracts)
        }
    };
}

export function prepareTaggedRelease(raw, tag, sourceCommit) {
    return prepareCandidate(raw, { version: stableReleaseVersion(tag), channel: 'production', sourceCommit });
}

async function main() {
    const root = process.cwd();
    const pkgPath = join(root, 'package.json');
    const source = await readFile(pkgPath, 'utf8');
    const pkg = JSON.parse(source);
    const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const directory = join(root, releaseArchive);
    await rm(directory, { recursive: true, force: true });
    if (process.argv[2] === '--internal-alpha') {
        const version = internalAlphaVersion(pkg.version, process.env.CI_PIPELINE_IID);
        const input = await fetchLiveOpenApi('alpha');
        const candidate = prepareCandidate(input, { version, channel: 'alpha', sourceCommit });
        await writeCandidate(directory, pkgPath, { ...pkg, publishConfig: { access: 'restricted', registry: internalRegistry } }, candidate);
        return;
    }
    const tag = process.env.CI_COMMIT_TAG;
    stableReleaseVersion(tag);
    const raw = await fetchLiveOpenApi('production');
    const candidate = prepareTaggedRelease(raw, tag, sourceCommit);
    await writeCandidate(directory, pkgPath, pkg, candidate);
}

async function writeCandidate(directory, pkgPath, pkg, candidate) {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'manifest.json'), JSON.stringify(candidate.manifest, null, 2) + '\n');
    await writeFile(join(directory, 'openapi.json.gz'), candidate.archive);
    await writeFile(pkgPath, JSON.stringify({ ...pkg, version: candidate.manifest.version }, null, 4) + '\n');
    console.log(
        `Prepared ${candidate.manifest.channel} SDK v${candidate.manifest.version} from ${candidate.manifest.url} (${candidate.manifest.openapiSha256}).`
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
