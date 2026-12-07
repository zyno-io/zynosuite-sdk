import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/publish-internal-alpha.mjs', import.meta.url));
const sourceCommit = 'a'.repeat(40);

test('protected main publishes the tested archive only to the internal alpha tag', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'zyno-internal-alpha-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const registry = 'https://npm.s24.dev/';
    const version = '0.1.0-alpha.42';
    mkdirSync(join(cwd, '.working/release'), { recursive: true });
    mkdirSync(join(cwd, 'package'));
    writeFileSync(join(cwd, '.working/release/manifest.json'), JSON.stringify({ version, channel: 'alpha', sourceCommit }));
    writeFileSync(
        join(cwd, 'package/package.json'),
        JSON.stringify({ name: '@zyno-io/zynosuite-sdk', version, publishConfig: { access: 'restricted', registry } })
    );
    execFileSync('tar', ['-czf', '.working/release/sdk.tgz', 'package/package.json'], { cwd });
    const trace = join(cwd, 'npm.log');
    writeFileSync(join(cwd, 'git'), `#!/bin/sh\nprintf '%s\\trefs/heads/main\\n' "${sourceCommit}"\n`, { mode: 0o700 });
    writeFileSync(
        join(cwd, 'npm'),
        `#!/bin/sh
printf '%s\\n' "$*" >> "${trace}"
if [ "$1" = view ]; then
    echo 'npm error E404' >&2
    exit 1
fi
`,
        { mode: 0o700 }
    );
    const env = {
        ...process.env,
        PATH: cwd + delimiter + process.env.PATH,
        CI_COMMIT_BRANCH: 'main',
        CI_COMMIT_REF_PROTECTED: 'true',
        CI_COMMIT_SHA: sourceCommit,
        CI_PIPELINE_IID: '42',
        PRIVATE_NPM_PUBLISHER_TOKEN: 'fixture-only'
    };
    const result = spawnSync(process.execPath, [script], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const commands = readFileSync(trace, 'utf8');
    assert.match(commands, /publish .*sdk\.tgz --access restricted --tag alpha .* --registry https:\/\/npm\.s24\.dev\//);
    assert.doesNotMatch(commands, /registry\.npmjs\.org|fixture-only/);
    const rejected = spawnSync(process.execPath, [script], { cwd, env: { ...env, CI_COMMIT_BRANCH: '_production' }, encoding: 'utf8' });
    assert.notEqual(rejected.status, 0);
    assert.equal(readFileSync(trace, 'utf8'), commands);
});
