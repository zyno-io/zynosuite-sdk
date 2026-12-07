import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { parse } from 'yaml';

import { githubReleaseRemote, mirrorApprovedRelease } from '../scripts/mirror-approved-release.mjs';
import { liveSpecUrls, sha256 } from '../scripts/live-openapi.mjs';

function fixture(t) {
    const directory = mkdtempSync(join(tmpdir(), 'suite-release-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const cwd = join(directory, 'checkout');
    const source = join(directory, 'internal.git');
    const destination = join(directory, 'public.git');
    mkdirSync(cwd);
    const git = (...args) =>
        execFileSync('git', ['-c', 'user.name=Codex', '-c', 'user.email=codex@openai.com', ...args], {
            cwd,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
        }).trim();
    git('init', '--bare', source);
    git('init', '--bare', destination);
    git('init', '-b', 'main');
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: '0.1.0' }));
    mkdirSync(join(cwd, 'plans'));
    writeFileSync(join(cwd, 'plans', 'internal.md'), 'Internal planning');
    git('add', 'package.json', 'plans');
    git('commit', '-m', 'Release fixture\n\nCo-authored-by: Codex <codex@openai.com>');
    git('remote', 'add', 'origin', source);
    git('push', 'origin', 'main', 'main:refs/heads/internal-planning');
    const candidate = join(directory, 'candidate');
    mkdirSync(candidate);
    const prepare = (commit, version = '0.1.0', previousPublicHead = null) => {
        const openapi = Buffer.from('{"openapi":"3.1.0"}');
        writeFileSync(join(candidate, 'openapi.json.gz'), gzipSync(openapi));
        writeFileSync(
            join(candidate, 'manifest.json'),
            JSON.stringify({
                schemaVersion: 1,
                version,
                channel: 'production',
                url: liveSpecUrls.production,
                sourceCommit: commit,
                previousPublicHead,
                openapiSha256: sha256(openapi),
                contractSha256: sha256(openapi)
            })
        );
    };
    const options = { cwd, source, destination, approvedTag: 'v0.1.0', commit: git('rev-parse', 'HEAD'), candidate };
    prepare(options.commit);
    const publicRefs = () => git('ls-remote', '--heads', '--tags', destination);
    return { git, options, publicRefs, prepare };
}

test('public mirror requires the exact version approval before writing refs', t => {
    const { options, publicRefs } = fixture(t);
    for (const approvedTag of [undefined, '', 'true', 'v0.2.0']) {
        assert.throws(() => mirrorApprovedRelease({ ...options, approvedTag }), /Explicit approval/);
    }
    assert.equal(publicRefs(), '');
});

test('public mirror reads the version from the prepared candidate', t => {
    const { options, publicRefs } = fixture(t);
    writeFileSync(join(options.cwd, 'package.json'), JSON.stringify({ version: '0.2.0' }));
    assert.throws(() => mirrorApprovedRelease({ ...options, approvedTag: 'v0.2.0' }), /Explicit approval must name v0\.1\.0/);
    assert.equal(publicRefs(), '');
});

test('first approved release creates only public main and its tag and can be retried', t => {
    const { git, options, publicRefs } = fixture(t);
    const approved = mirrorApprovedRelease(options);
    assert.equal(approved.tag, 'v0.1.0');
    assert.notEqual(approved.commit, options.commit);
    assert.equal(git('--git-dir', options.destination, 'rev-list', '--count', 'main'), '1');
    assert.deepEqual(git('--git-dir', options.destination, 'ls-tree', '-r', '--name-only', 'main').split('\n'), [
        'package.json',
        'release/manifest.json',
        'release/openapi.json.gz'
    ]);
    assert.equal(JSON.parse(git('--git-dir', options.destination, 'show', 'main:package.json')).version, '0.1.0');
    const internalObject = spawnSync('git', ['--git-dir', options.destination, 'cat-file', '-e', options.commit]);
    assert.notEqual(internalObject.status, 0);
    const refs = publicRefs();
    assert.match(refs, /refs\/heads\/main/);
    assert.match(refs, /refs\/tags\/v0\.1\.0/);
    assert.doesNotMatch(refs, /internal-planning/);
    assert.equal(refs.split('\n').length, 2);
    assert.match(git('ls-remote', '--tags', options.source), /refs\/tags\/v0\.1\.0/);
    mirrorApprovedRelease(options);
    assert.equal(publicRefs(), refs);
});

test('the public mirror uses repo-key SSH even when the runner rewrites GitHub URLs', t => {
    const { git, options } = fixture(t);
    const settings = join(options.cwd, 'runner.gitconfig');
    const shim = join(options.cwd, 'ssh-fixture');
    writeFileSync(settings, '[url "https://oauth.invalid/"]\n    insteadOf = ssh://git@github.com/\n');
    writeFileSync(
        shim,
        `#!/bin/sh
case "$*" in
    *git-upload-pack*) exec git-upload-pack "${options.destination}" ;;
    *git-receive-pack*) exec git-receive-pack "${options.destination}" ;;
    *) exit 77 ;;
esac
`,
        { mode: 0o700 }
    );
    const vars = { GIT_CONFIG_GLOBAL: settings, GIT_SSH_COMMAND: shim };
    for (const [key, value] of Object.entries(vars)) {
        const previous = process.env[key];
        process.env[key] = value;
        t.after(() => {
            if (previous === undefined) delete process.env[key];
            else process.env[key] = previous;
        });
    }
    assert.equal(git('ls-remote', '--get-url', githubReleaseRemote), 'https://oauth.invalid/zyno-io/zynosuite-sdk.git');
    const release = mirrorApprovedRelease({ ...options, destination: githubReleaseRemote });
    assert.equal(git('--git-dir', options.destination, 'rev-parse', 'main'), release.commit);
});

test('a second release has only the previous public release as its parent', t => {
    const { git, options, prepare } = fixture(t);
    const first = mirrorApprovedRelease(options);
    prepare(options.commit, '0.1.1', first.commit);
    const second = mirrorApprovedRelease({ ...options, approvedTag: 'v0.1.1' });
    assert.equal(JSON.parse(git('--git-dir', options.destination, 'show', 'main:package.json')).version, '0.1.1');
    assert.equal(git('--git-dir', options.destination, 'rev-list', 'main'), [second.commit, first.commit].join('\n'));
});

test('stale default-branch pipelines cannot publish their earlier checkout', t => {
    const { git, options, publicRefs } = fixture(t);
    git('commit', '--allow-empty', '-m', 'New internal head\n\nCo-authored-by: Codex <codex@openai.com>');
    git('push', 'origin', 'main');
    git('checkout', '--detach', options.commit);
    assert.throws(() => mirrorApprovedRelease(options), /stale/);
    assert.equal(publicRefs(), '');
});

test('an existing conflicting public tag is immutable', t => {
    const { git, options, publicRefs } = fixture(t);
    git('commit', '--allow-empty', '-m', 'Different commit\n\nCo-authored-by: Codex <codex@openai.com>');
    git('push', options.destination, 'HEAD:refs/tags/v0.1.0');
    git('checkout', '--detach', options.commit);
    const before = publicRefs();
    assert.throws(() => mirrorApprovedRelease(options), /Immutable release tag/);
    assert.equal(publicRefs(), before);
    assert.equal(git('ls-remote', '--tags', options.source), '');
});

test('unexpected public development branches stop publication', t => {
    const { git, options, publicRefs } = fixture(t);
    git('push', options.destination, 'HEAD:refs/heads/development');
    const before = publicRefs();
    assert.throws(() => mirrorApprovedRelease(options), /development branch/);
    assert.equal(publicRefs(), before);
});

test('divergent public history is never force-pushed', t => {
    const { git, options, publicRefs } = fixture(t);
    const unrelated = git('commit-tree', 'HEAD^{tree}', '-m', 'Unrelated root\n\nCo-authored-by: Codex <codex@openai.com>');
    git('push', options.destination, `${unrelated}:refs/heads/main`);
    const before = publicRefs();
    assert.throws(() => mirrorApprovedRelease(options), /public main has advanced/);
    assert.equal(publicRefs(), before);
});

test('GitLab preview and stable jobs have separate protected-branch gates', () => {
    const path = new URL('../.gitlab-ci.yml', import.meta.url);
    if (existsSync(path)) {
        const internal = parse(readFileSync(path, 'utf8'));
        const release = internal.publish_github_release;
        assert.equal(release.rules.length, 2);
        assert.match(release.rules[0].if, /"_production".*CI_COMMIT_REF_PROTECTED.*"push"/);
        assert.equal(release.rules[1].when, 'manual');
        assert.match(internal.publish_internal_alpha.rules[0].if, /"_dev".*CI_COMMIT_REF_PROTECTED/);
        assert.equal(release.environment.name, 'github-release');
        assert.deepEqual(release.needs, ['prepare_sdk_release', 'dependency_scan']);
        assert.deepEqual(internal.prepare_sdk_release.artifacts.paths, ['.working/release/']);
    }
    for (const filename of ['docs.yml', 'package.yml']) {
        const workflow = parse(readFileSync(new URL(`../.github/workflows/${filename}`, import.meta.url), 'utf8'));
        assert.deepEqual(workflow.on, { push: { tags: ['v*', '!v*-*'] } });
    }
});

test('a different contract cannot replace the candidate under an approved tag', t => {
    const { options, publicRefs } = fixture(t);
    const release = mirrorApprovedRelease(options);
    const path = join(options.candidate, 'manifest.json');
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    const raw = Buffer.from('changed spec');
    writeFileSync(join(options.candidate, 'openapi.json.gz'), gzipSync(raw));
    writeFileSync(path, JSON.stringify({ ...manifest, openapiSha256: sha256(raw) }));
    assert.throws(() => mirrorApprovedRelease(options), /Immutable release tag/);
    assert.match(publicRefs(), new RegExp(release.commit));
});

test('a corrupt candidate cannot tag or publish', t => {
    const { options, publicRefs } = fixture(t);
    writeFileSync(join(options.candidate, 'openapi.json.gz'), gzipSync('changed spec'));
    assert.throws(() => mirrorApprovedRelease(options), /checksum does not match/);
    assert.equal(publicRefs(), '');
});

test('an existing npm version must match the tested release archive byte for byte', t => {
    const {
        options: { cwd }
    } = fixture(t);
    mkdirSync(join(cwd, 'package'));
    writeFileSync(join(cwd, 'package', 'package.json'), JSON.stringify({ version: '0.1.0' }));
    execFileSync('tar', ['-czf', 'package/zynosuite-sdk.tgz', 'package/package.json'], { cwd });
    const archive = readFileSync(join(cwd, 'package', 'zynosuite-sdk.tgz'));
    const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
    const workflow = parse(readFileSync(new URL('../.github/workflows/package.yml', import.meta.url), 'utf8'));
    const step = workflow.jobs.release.steps.find(step => step.name === 'Publish tested archive using npm trusted publishing');
    const script = `
      npm() {
        if [ "$1" != view ]; then exit 9; fi
        if [ "$3" = version ]; then echo "0.1.0"; else echo "$NPM_INTEGRITY"; fi
      }
      ${step.run}
    `;
    const run = npmIntegrity => {
        const result = spawnSync('sh', ['-c', script], { cwd, encoding: 'utf8', env: { ...process.env, NPM_INTEGRITY: npmIntegrity } });
        if (result.error) throw result.error;
        return result;
    };
    const identical = run(integrity);
    assert.equal(identical.status, 0, identical.stderr);
    const different = run('sha512-different');
    assert.equal(different.status, 1);
    assert.match(different.stderr, /already exists with a different archive/);
    const firstPublish = spawnSync(
        'sh',
        [
            '-c',
            `
          npm() {
            if [ "$1" = view ]; then return 1; fi
            printf '%s\n' "$*"
          }
          ${step.run}
        `
        ],
        { cwd, encoding: 'utf8' }
    );
    assert.equal(firstPublish.status, 0, firstPublish.stderr);
    assert.match(firstPublish.stdout, /publish .* --tag latest/);
});
