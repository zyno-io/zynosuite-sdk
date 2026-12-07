import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stableReleaseVersion, verifyReleaseOpenApi } from './live-openapi.mjs';

export const githubReleaseRemote = 'ssh://git@github.com/zyno-io/zynosuite-sdk.git';

function git(cwd, args, options = {}) {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...options }).trim();
}
function remoteRefs(cwd, remote, options) {
    const output = git(cwd, ['ls-remote', '--heads', '--tags', remote], options);
    return new Map(
        output
            .split('\n')
            .filter(Boolean)
            .map(line => {
                const [sha, ref] = line.split('\t');
                return [ref, sha];
            })
    );
}
function tagCommit(refs, tag) {
    return refs.get(`refs/tags/${tag}^{}`) ?? refs.get(`refs/tags/${tag}`);
}

const publicPaths = [
    '.github/workflows',
    '.gitignore',
    '.oxfmtrc.json',
    '.oxlintrc.json',
    '.yarnrc.yml',
    'CONTRIBUTING.md',
    'LICENSE',
    'README.md',
    'RELEASING.md',
    'docs',
    'examples',
    'package.json',
    'scripts',
    'src',
    'tests',
    'tools',
    'tsconfig.json',
    'yarn.lock'
];

function exportTree(cwd, commit, files) {
    const dir = mkdtempSync(join(tmpdir(), 'zynosuite-release-index-'));
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
    try {
        git(cwd, ['read-tree', '--empty'], { env });
        const entries = execFileSync('git', ['ls-tree', '-r', '-z', commit, '--', ...publicPaths], { cwd });
        git(cwd, ['update-index', '-z', '--index-info'], { env, input: entries });
        for (const [path, content] of Object.entries(files)) {
            const blob = git(cwd, ['hash-object', '-w', '--stdin'], { input: content });
            git(cwd, ['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], { env });
        }
        return git(cwd, ['write-tree'], { env });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function createReleaseCommit(cwd, tag, tree, parent, sourceCommit) {
    const date = git(cwd, ['show', '-s', '--format=%cI', sourceCommit]);
    const env = {
        ...process.env,
        GIT_AUTHOR_NAME: 'ZynoSuite SDK Release',
        GIT_AUTHOR_EMAIL: 'support@zyno.io',
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_NAME: 'ZynoSuite SDK Release',
        GIT_COMMITTER_EMAIL: 'support@zyno.io',
        GIT_COMMITTER_DATE: date
    };
    const message = `Release ${tag}\n\nSource-Commit: ${sourceCommit}\nCo-authored-by: Codex <codex@openai.com>`;
    return git(cwd, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message], { env });
}

function isAncestor(cwd, older, newer) {
    const result = spawnSync('git', ['merge-base', '--is-ancestor', older, newer], { cwd, encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status > 1 || result.status === null) throw new Error(`Cannot compare release history: ${result.stderr.trim()}`);
    return result.status === 0;
}

function compareVersions(left, right) {
    const previous = right.split('.').map(BigInt);
    for (const [index, part] of left.split('.').map(BigInt).entries()) {
        if (part !== previous[index]) return part > previous[index] ? 1 : -1;
    }
    return 0;
}

function readPublicRelease(cwd, publicCommit) {
    try {
        const message = git(cwd, ['show', '-s', '--format=%B', publicCommit]);
        const [, tag] = /^Release (v[^\s]+)$/m.exec(message) ?? [];
        const [, sourceCommit] = /^Source-Commit: ([a-f0-9]{40})$/m.exec(message) ?? [];
        const version = stableReleaseVersion(tag);
        const manifest = JSON.parse(git(cwd, ['show', `${publicCommit}:release/manifest.json`]));
        if (sourceCommit && manifest.sourceCommit === sourceCommit && manifest.version === version && manifest.channel === 'production') {
            return { tag, sourceCommit, version };
        }
    } catch {
        // Only curated exports have release metadata and a matching source trailer.
    }
    throw new Error('Public commit is not an approved SDK release export');
}

/** Publish an approved tag without sharing internal commit history. */
export function mirrorApprovedRelease({ cwd, approvedTag: tag, commit, source = 'origin', destination, candidate }) {
    const version = stableReleaseVersion(tag);
    if (!/^[a-f0-9]{40}$/.test(commit ?? '') || git(cwd, ['rev-parse', 'HEAD']) !== commit) throw new Error('Release commit must match checkout');
    const tagRef = `refs/tags/${tag}`;
    const mainRef = 'refs/heads/main';
    const internal = remoteRefs(cwd, source);
    if (tagCommit(internal, tag) !== commit) throw new Error(`GitLab tag ${tag} must point to the checkout`);
    git(cwd, ['fetch', '--no-tags', source, mainRef]);
    if (!isAncestor(cwd, commit, 'FETCH_HEAD')) throw new Error('Release tag must point to a commit on GitLab main');

    const pkg = JSON.parse(git(cwd, ['show', `${commit}:package.json`]));
    const manifestSource = readFileSync(join(candidate, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestSource);
    if (
        manifest.version !== version ||
        manifest.channel !== 'production' ||
        manifest.sourceCommit !== commit ||
        !/^[a-f0-9]{64}$/.test(manifest.contractSha256)
    )
        throw new Error('SDK release candidate does not match the approved tag');
    const archive = readFileSync(join(candidate, 'openapi.json.gz'));
    verifyReleaseOpenApi(archive, manifest);
    const tree = exportTree(cwd, commit, {
        'package.json': JSON.stringify({ ...pkg, version }, null, 4) + '\n',
        'release/manifest.json': manifestSource,
        'release/openapi.json.gz': archive
    });

    // Keep release authentication on the repository deploy key even on runners with HTTPS URL rewrites.
    let publicOptions;
    if (destination === githubReleaseRemote) {
        const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', GIT_ALLOW_PROTOCOL: 'ssh' };
        delete env.GIT_CONFIG_PARAMETERS;
        publicOptions = { env };
    }
    const publicRefs = remoteRefs(cwd, destination, publicOptions);
    for (const ref of publicRefs.keys()) {
        if (ref.startsWith('refs/heads/') && ref !== mainRef) throw new Error('Public repository contains a development branch');
    }
    const publicTag = tagCommit(publicRefs, tag);
    const publicHead = publicRefs.get(mainRef);
    const matchesExport = publicCommit => {
        const release = readPublicRelease(cwd, publicCommit);
        return release.tag === tag && release.sourceCommit === commit && git(cwd, ['show', '-s', '--format=%T', publicCommit]) === tree;
    };
    if (publicTag) {
        git(cwd, ['fetch', '--no-tags', destination, tagRef], publicOptions);
        if (!matchesExport(publicTag)) throw new Error(`Immutable release tag ${tag} does not match this approved export`);
        return { tag, commit: publicTag };
    }

    let releaseCommit;
    if (publicHead) {
        git(cwd, ['fetch', '--no-tags', destination, mainRef], publicOptions);
        const head = readPublicRelease(cwd, publicHead);
        if (tagCommit(publicRefs, head.tag) !== publicHead) {
            if (!matchesExport(publicHead)) throw new Error('Public main has an unfinished SDK release. Retry its tag pipeline first.');
            releaseCommit = publicHead;
        } else if (!isAncestor(cwd, head.sourceCommit, commit) || compareVersions(version, head.version) <= 0) {
            // An older release is still available by its tag, while main remains on the current SDK.
            releaseCommit = createReleaseCommit(cwd, tag, tree, undefined, commit);
        }
    }
    if (!releaseCommit) {
        releaseCommit = createReleaseCommit(cwd, tag, tree, publicHead, commit);
        git(cwd, ['push', '--quiet', destination, `${releaseCommit}:${mainRef}`], publicOptions);
    }
    // A standalone tag push starts GitHub Actions even when the repository was empty.
    git(cwd, ['push', '--quiet', destination, `${releaseCommit}:${tagRef}`], publicOptions);
    return { tag, commit: releaseCommit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    if (process.env.CI_PIPELINE_SOURCE !== 'push' || process.env.CI_COMMIT_REF_PROTECTED !== 'true') {
        throw new Error('Public releases require a push to a protected stable tag');
    }
    const result = mirrorApprovedRelease({
        cwd: process.cwd(),
        approvedTag: process.env.CI_COMMIT_TAG,
        commit: process.env.CI_COMMIT_SHA,
        candidate: resolve('.working/release'),
        destination: githubReleaseRemote
    });
    console.log(`Published approved release ${result.tag} at ${result.commit}`);
}
