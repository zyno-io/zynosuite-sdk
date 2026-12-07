import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { contractDigest, generateContracts } from './generate-openapi.mjs';
import { fetchLiveOpenApi, liveSpecUrls, sha256 } from './live-openapi.mjs';
import { internalRegistry } from './registries.mjs';

export const releaseArchive = '.working/release';
const publicRepo = 'https://github.com/zyno-io/zynosuite-sdk.git';
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-alpha\.([1-9]\d*))?$/;

function parseVersion(value) {
    const match = versionPattern.exec(value);
    if (!match) return;
    const [major, minor, patch] = match.slice(1, 4).map(Number);
    return { value, major, minor, patch, alpha: match[4] ? Number(match[4]) : undefined };
}

function compare(a, b) {
    return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

export function releaseVersion(base, publicVersions, internalVersions) {
    const floor = parseVersion(base);
    if (!floor) throw new Error('Invalid SDK base version');
    const stable = versions =>
        versions
            .map(parseVersion)
            .filter(item => item && !item.alpha)
            .sort(compare);
    const released = stable(publicVersions).at(-1);
    const newest = stable([...publicVersions, ...internalVersions]).at(-1);
    const next = newest && compare(newest, floor) >= 0 ? { ...newest, patch: newest.patch + 1 } : floor;
    return { version: `${next.major}.${next.minor}.${next.patch}`, previousVersion: released?.value };
}

export function internalAlphaVersion(base, pipelineIid) {
    const floor = parseVersion(base);
    if (!floor || !/^[1-9]\d*$/.test(pipelineIid ?? '')) throw new Error('Invalid SDK base version or CI pipeline IID');
    return `${floor.major}.${floor.minor}.${floor.patch}-alpha.${pipelineIid}`;
}

function git(args, options = {}) {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();
}

function prepareCandidate(input, { version, channel, sourceCommit, previousPublicHead = null, previousVersion = null }) {
    const contracts = generateContracts(input);
    return {
        archive: gzipSync(input),
        manifest: {
            schemaVersion: 1,
            version,
            channel,
            url: liveSpecUrls[channel],
            sourceCommit,
            previousPublicHead,
            previousVersion,
            openapiSha256: sha256(input),
            contractSha256: contractDigest(contracts)
        }
    };
}

export async function prepareLiveRelease({
    base,
    sourceCommit,
    publicRefs,
    internalVersions,
    previousManifest,
    force = false,
    promotion = false,
    raw
}) {
    const publicVersions = [...publicRefs.keys()].filter(ref => ref.startsWith('refs/tags/v')).map(ref => ref.slice('refs/tags/v'.length));
    const { version, previousVersion } = releaseVersion(base, publicVersions, internalVersions);
    const input = raw ?? (await fetchLiveOpenApi('production'));
    const candidate = prepareCandidate(input, {
        version,
        channel: 'production',
        sourceCommit,
        previousVersion,
        previousPublicHead: publicRefs.get('refs/heads/main')
    });
    const sourceChanged = promotion && previousManifest?.sourceCommit !== sourceCommit;
    if (!force && !sourceChanged && previousManifest?.contractSha256 === candidate.manifest.contractSha256) return;
    return candidate;
}

async function main() {
    const root = process.cwd();
    const pkgPath = join(root, 'package.json');
    const source = await readFile(pkgPath, 'utf8');
    const pkg = JSON.parse(source);
    const sourceCommit = git(['rev-parse', 'HEAD']);
    const directory = join(root, releaseArchive);
    await rm(directory, { recursive: true, force: true });
    if (process.argv[2] === '--internal-alpha') {
        const version = internalAlphaVersion(pkg.version, process.env.CI_PIPELINE_IID);
        const input = await fetchLiveOpenApi('alpha');
        const candidate = prepareCandidate(input, { version, channel: 'alpha', sourceCommit });
        await writeCandidate(directory, pkgPath, { ...pkg, publishConfig: { access: 'restricted', registry: internalRegistry } }, candidate);
        return;
    }
    const refs = git(['ls-remote', '--refs', '--heads', '--tags', publicRepo]);
    const publicRefs = new Map(
        refs
            .split('\n')
            .filter(Boolean)
            .map(line => line.split('\t').reverse())
    );
    const internalVersions = git(['tag', '--list', 'v*'])
        .split('\n')
        .filter(Boolean)
        .map(tag => tag.slice(1));
    const publicVersions = [...publicRefs.keys()].filter(ref => ref.startsWith('refs/tags/v')).map(ref => ref.slice('refs/tags/v'.length));
    const { previousVersion } = releaseVersion(pkg.version, publicVersions, internalVersions);
    let previousManifest;
    if (previousVersion) {
        const ref = `refs/tags/v${previousVersion}`;
        git(['fetch', '--no-tags', '--depth=1', publicRepo, ref]);
        const commit = git(['rev-parse', 'FETCH_HEAD']);
        const tree = git(['ls-tree', '--name-only', commit, '--', 'release']);
        if (tree === 'release') previousManifest = JSON.parse(git(['show', `${commit}:release/manifest.json`]));
    }
    const candidate = await prepareLiveRelease({
        base: pkg.version,
        sourceCommit,
        promotion: process.env.CI_PIPELINE_SOURCE === 'push',
        publicRefs,
        internalVersions,
        previousManifest,
        force: process.env.SDK_RELEASE_FORCE === '1'
    });
    if (!candidate) {
        console.log(`No SDK contract change since v${previousVersion}.`);
        return;
    }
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
