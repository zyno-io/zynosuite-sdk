import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyReleaseOpenApi } from './live-openapi.mjs';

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

/** Publish exactly one approved commit and version; never mirror development branches. */
export function mirrorApprovedRelease({ cwd, approvedTag, commit, branch = 'main', source = 'origin', destination, candidate }) {
    if (!/^[a-f0-9]{40}$/.test(commit ?? '') || git(cwd, ['rev-parse', 'HEAD']) !== commit) throw new Error('Release commit must match checkout');
    const pkg = JSON.parse(git(cwd, ['show', `${commit}:package.json`]));
    if (!candidate) throw new Error('No prepared SDK release candidate');
    const manifestSource = readFileSync(join(candidate, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestSource);
    const { version, channel, sourceCommit, previousPublicHead, contractSha256 } = manifest;
    const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
    if (!versionPattern.test(version) || channel !== 'production') throw new Error('The public mirror requires a stable release');
    const tag = `v${version}`;
    if (approvedTag !== tag) throw new Error(`Explicit approval must name ${tag}`);
    if (sourceCommit !== commit || !/^[a-f0-9]{64}$/.test(contractSha256)) throw new Error('SDK release candidate does not match checkout');
    const archive = readFileSync(join(candidate, 'openapi.json.gz'));
    verifyReleaseOpenApi(archive, manifest);
    const internal = remoteRefs(cwd, source);
    if (internal.get(`refs/heads/${branch}`) !== commit) throw new Error('Release pipeline is stale: checkout is no longer the release branch head');
    // A CI runner's Git defaults can rewrite GitHub URLs to HTTPS and use an OAuth credential without workflow access.
    // The public mirror always uses the repository deploy key. Keep the internal GitLab push on its existing transport.
    let publicOptions;
    if (destination === githubReleaseRemote) {
        const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0', GIT_ALLOW_PROTOCOL: 'ssh' };
        delete env.GIT_CONFIG_PARAMETERS;
        publicOptions = { env };
    }
    const publicRefs = remoteRefs(cwd, destination, publicOptions);
    for (const ref of publicRefs.keys()) {
        if (ref.startsWith('refs/heads/') && ref !== 'refs/heads/main') throw new Error('Public repository contains a development branch');
    }
    const internalTag = tagCommit(internal, tag);
    if (internalTag && internalTag !== commit) throw new Error(`Immutable release tag ${tag} already points to another commit`);
    const publicHead = publicRefs.get('refs/heads/main');
    const publicTag = tagCommit(publicRefs, tag);
    if (!publicTag && (publicHead ?? null) !== previousPublicHead) throw new Error('SDK release candidate is stale: public main has advanced');
    const tree = exportTree(cwd, commit, {
        'package.json': JSON.stringify({ ...pkg, version }, null, 4) + '\n',
        'release/manifest.json': manifestSource,
        'release/openapi.json.gz': archive
    });
    let releaseCommit;
    if (publicHead) git(cwd, ['fetch', '--no-tags', destination, 'refs/heads/main'], publicOptions);
    if (publicTag) {
        if (
            publicTag !== publicHead ||
            git(cwd, ['show', '-s', '--format=%T', publicHead]) !== tree ||
            !git(cwd, ['show', '-s', '--format=%B', publicHead]).split('\n').includes(`Source-Commit: ${commit}`)
        )
            throw new Error(`Immutable release tag ${tag} does not match this approved export`);
        releaseCommit = publicTag;
    } else {
        if (
            publicHead &&
            (!git(cwd, ['show', '-s', '--format=%B', publicHead])
                .split('\n')
                .some(line => /^Source-Commit: [a-f0-9]{40}$/.test(line)) ||
                ![...publicRefs.keys()].some(
                    ref => /^refs\/tags\/v[^^]+$/.test(ref) && tagCommit(publicRefs, ref.slice('refs/tags/'.length)) === publicHead
                ))
        )
            throw new Error('Public main is not an approved release commit');
        releaseCommit = createReleaseCommit(cwd, tag, tree, publicHead, commit);
    }
    // An existing local tag must agree too. Never force-update either remote.
    const localTag = git(cwd, ['tag', '--list', tag]) ? git(cwd, ['rev-parse', `${tag}^{commit}`]) : undefined;
    if (localTag && localTag !== commit) throw new Error('Local release tag points to another commit');
    if (!localTag) git(cwd, ['tag', tag, commit]);
    git(cwd, ['push', '--quiet', source, `refs/tags/${tag}:refs/tags/${tag}`]);
    git(cwd, ['push', '--quiet', '--atomic', destination, `${releaseCommit}:refs/heads/main`, `${releaseCommit}:refs/tags/${tag}`], publicOptions);
    return { tag, commit: releaseCommit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    if (process.env.CI_COMMIT_BRANCH !== '_production' || process.env.CI_COMMIT_REF_PROTECTED !== 'true') {
        throw new Error('Public releases require protected _production');
    }
    const candidate = resolve('.working/release');
    const manifest = JSON.parse(readFileSync(join(candidate, 'manifest.json'), 'utf8'));
    const approvedTag = process.env.CI_PIPELINE_SOURCE === 'push' ? `v${manifest.version}` : process.env.SDK_APPROVED_RELEASE;
    const result = mirrorApprovedRelease({
        cwd: process.cwd(),
        approvedTag,
        commit: process.env.CI_COMMIT_SHA,
        branch: '_production',
        candidate,
        destination: githubReleaseRemote
    });
    console.log(`Published approved release ${result.tag} at ${result.commit}`);
}
