import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { internalAlphaTag, internalRegistry } from './registries.mjs';

const { CI_COMMIT_BRANCH, CI_COMMIT_REF_PROTECTED, CI_COMMIT_SHA, PRIVATE_NPM_PUBLISHER_TOKEN } = process.env;
if (CI_COMMIT_BRANCH !== 'main' || CI_COMMIT_REF_PROTECTED !== 'true') throw new Error('Internal previews require protected main');
const remoteHead = execFileSync('git', ['ls-remote', 'origin', 'refs/heads/main'], { encoding: 'utf8' }).split(/\s/, 1)[0];
if (remoteHead !== CI_COMMIT_SHA) {
    console.log('A newer main commit is available. Skipping this preview.');
    process.exit(0);
}

const directory = resolve('.working/release');
const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
const archive = join(directory, 'sdk.tgz');
const pkgSource = execFileSync('tar', ['-xOf', archive, 'package/package.json'], { encoding: 'utf8' });
const pkg = JSON.parse(pkgSource);
const [, iid] = /-alpha\.([1-9]\d*)$/.exec(pkg.version) ?? [];
if (
    !iid ||
    iid !== process.env.CI_PIPELINE_IID ||
    pkg.name !== '@zyno-io/zynosuite-sdk' ||
    pkg.publishConfig?.registry !== internalRegistry ||
    pkg.publishConfig.access !== 'restricted' ||
    manifest.version !== pkg.version ||
    manifest.channel !== 'alpha' ||
    manifest.sourceCommit !== CI_COMMIT_SHA
)
    throw new Error('Internal SDK preview does not match this protected pipeline');
if (!PRIVATE_NPM_PUBLISHER_TOKEN) throw new Error('Missing PRIVATE_NPM_PUBLISHER_TOKEN');

const temp = mkdtempSync(join(tmpdir(), 'zyno-sdk-publish-'));
try {
    const config = join(temp, 'npmrc');
    writeFileSync(config, `//npm.s24.dev/:_authToken=${PRIVATE_NPM_PUBLISHER_TOKEN}\n`, { mode: 0o600 });
    const env = { ...process.env, NPM_CONFIG_USERCONFIG: config };
    const npm = args => execFileSync('npm', [...args, '--registry', internalRegistry], { cwd: temp, env, encoding: 'utf8' }).trim();
    const view = (version, field) => {
        try {
            const value = npm(['view', `${pkg.name}@${version}`, field, '--json']);
            return value ? JSON.parse(value) : undefined;
        } catch (error) {
            if (error.status && /E404|ETARGET/.test(error.stderr ?? '')) return undefined;
            throw error;
        }
    };
    const current = view(internalAlphaTag, 'version');
    const currentIid = /-alpha\.([1-9]\d*)$/.exec(current ?? '')?.[1];
    if (currentIid && BigInt(currentIid) > BigInt(iid)) {
        console.log('A newer SDK preview is already tagged.');
    } else {
        const existing = view(pkg.version, 'dist.integrity');
        if (existing) {
            const integrity = 'sha512-' + createHash('sha512').update(readFileSync(archive)).digest('base64');
            if (existing !== integrity) throw new Error(`Internal SDK version ${pkg.version} already exists with a different archive`);
            if (current !== pkg.version) npm(['dist-tag', 'add', `${pkg.name}@${pkg.version}`, internalAlphaTag]);
        } else {
            npm(['publish', archive, '--access', 'restricted', '--tag', internalAlphaTag, '--ignore-scripts', '--provenance=false']);
        }
        console.log(`Published ${pkg.name}@${pkg.version} to internal npm under ${internalAlphaTag}.`);
    }
} finally {
    rmSync(temp, { recursive: true, force: true });
}
