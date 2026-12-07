# Releasing the package and documentation

The private [ZynoSuite SDK GitLab project](https://git.s24.dev/signal24/products/zyno/zynosuite-sdk) is the source of truth. All development branches, issues, planning and merge requests stay there. The [GitHub repository](https://github.com/zyno-io/zynosuite-sdk) receives approved releases only, with pull requests and issues disabled.

GitLab uses protected `_dev` for development and protected `_production` for public releases. Open SDK MRs against `_dev`. Promoting `_dev` to `_production` approves the public release.

## Install an internal preview

The `_dev` pipeline builds the SDK against the alpha gateway. After validation and the dependency scan, it publishes `<base>-alpha.<pipeline IID>` to [internal npm](https://npm.s24.dev/) under the `alpha` dist-tag. Authenticate with the internal registry before installing:

```bash
npm install @zyno-io/zynosuite-sdk@alpha --registry https://npm.s24.dev/
```

The alpha npm tag stays on the newest successful preview. The pipeline uses the protected `PRIVATE_NPM_PUBLISHER_TOKEN` CI variable.

## Check a change

Use Node 26. It does not bundle Corepack, so install it first.

```bash
npm install --global corepack --force
corepack enable
yarn install --immutable
yarn check
yarn lint
yarn format:check
```

`yarn check` covers types, runtime tests, contract regeneration, packed examples, the documentation build, links and package verification. GitLab runs these checks and a dependency scan for branches and MRs. A change needs no backend checkout or private registry credentials.

## Prepare a public release

The `_production` pipeline reads the production gateway spec and checks the SDK against it. A promotion prepares a stable candidate for the promoted commit. Scheduled and on-demand runs prepare a candidate when the SDK contract has changed. For an SDK-only release, start an on-demand pipeline with `SDK_RELEASE_FORCE=1`.

Preparation chooses the next available stable version from the base version and prior tags. It regenerates the Integration SDK from all published gateway operations and the App SDK from the reviewed browser operations. The job archives the original OpenAPI bytes with the source commit, candidate version and checksums. The candidate expires after 14 days.

For local development, `yarn openapi:generate` refreshes `src/generated/` from the live gateway. Set `SDK_RELEASE_CHANNEL` to try the other environment or pass a saved gateway JSON file to reproduce a result. The generated file set and the SDK's built documentation stay out of the development repository.

The npm archive includes `dist/api-reference-examples.json` and the naming function in `scripts/gateway-names.mjs`. The SDK compiles its TypeScript examples and checks the requests they send. The API reference uses the same naming function to derive SDK method names from OpenAPI.

The generator derives resource namespaces from OpenAPI tags. For a dotted Suite tag such as `suiteCrm.contacts`, it uses the entire module name before the dot and the entire controller name after it. It strips the matching HTTP verb, module, and controller prefix from the operation ID, then uses the remaining action. The complete action `Index` becomes `list`, and `Show` becomes `get`. An operation with a different prefix keeps its full ID.

For an exception, set `x-zyno-sdk-path` on the operation to a dotted path relative to `suite.api`, such as `crm.contacts.delete`. Operation IDs remain the keys for request and response types.

## Repository configuration

The default GitLab branch is `_dev`. Both release branches disallow direct pushes and force pushes. MRs require a passing pipeline. Only Maintainers can merge and supply pipeline or job variable overrides.

The `publish_github_release` job runs after a promotion to protected `_production`. For scheduled or on-demand runs on that branch, play the job manually and set `SDK_APPROVED_RELEASE` to the exact prepared version.

Release credentials are project variables restricted to protected refs and the `github-release` environment:

- `GITHUB_RELEASE_SSH_KEY_B64`: a masked, base64-encoded private deploy key with write access to this GitHub repository only.
- `GITHUB_RELEASE_KNOWN_HOSTS`: reviewed GitHub SSH host keys, used with strict host checking. The public mirror uses SSH and the repository key even if the runner has other GitHub credentials.

GitLab must allow `CI_JOB_TOKEN` to push repository tags, and tags matching `v*` must be protected for Maintainers. The release job uses that short-lived token for the internal tag. It does not need a persistent GitLab token or a GitHub personal token. Key rotation and repository administration remain maintainer tasks.

The public repository is recreated empty during migration. It contains no development branches or source until the first approved release. If it ever needs recreating again, create `zyno-io/zynosuite-sdk` as an empty public repository, disable issues and pull requests, restore the deploy key and release environments, and then resume an approved release. Do not seed it with the private default branch or use `git push --mirror`.

Set GitHub Pages to GitHub Actions deployment. Create `release` and `github-pages` environments and allow the Pages environment to deploy tags matching `v*`. Once the package exists on npm, configure npm trusted publishing for `@zyno-io/zynosuite-sdk` with GitHub Actions: repository `zyno-io/zynosuite-sdk`, workflow `package.yml`, environment `release`. Every later release then publishes without a stored token. The first version needs an owner step; see [First npm release](#first-npm-release). No long-lived npm token belongs in either repository or CI.

The npm repository metadata points to the public release mirror for GitHub provenance. That does not make GitHub a development repository.

## Approve and publish a version

1. Promote the approved code from `_dev` to protected `_production`.
2. The pipeline prepares and checks the same candidate it will export. It verifies the archived input checksum and source commit, then checks that the release branch and public history still match.
3. GitLab creates an internal tag and atomically pushes the approved export to public `main` and its immutable tag.
4. GitHub Actions rebuilds the SDK and docs from the archived spec in the tag. The package workflow publishes the tested archive to public npm under `latest`.

For a separately approved scheduled or on-demand release, play `publish_github_release` on its `_production` pipeline with `SDK_APPROVED_RELEASE=v<version>`. The candidate job prints the version.

### What reaches GitHub

GitHub does not receive the internal commit or its history. The job exports a curated source tree as one new commit:

- **Contents.** The curated tree defined by `publicPaths` in the mirror script, plus the candidate version in `package.json` and its `release/manifest.json` and `release/openapi.json.gz`. Those two release files identify and reproduce the exact build input.
- **Parent.** The only parent is the previous public release commit. The first release has no parent. Internal branches, merge commits and MR refs never appear in public history.
- **Message.** `Release v<version>`, authored as `ZynoSuite SDK Release`, with a `Source-Commit:` trailer that names the internal commit.

The same version name is tagged twice, and both tags come from the same approved release:

| Tag           | Repository | Points at                                                           |
| ------------- | ---------- | ------------------------------------------------------------------- |
| Internal `v*` | GitLab     | The approved source commit on `_production`                         |
| Public `v*`   | GitHub     | The export commit, whose `Source-Commit:` trailer names that source |

The two tags have different commit IDs by design. To trace a public release to its source, read the trailer on the public tag, or look up the internal tag of the same name.

### Retry a failed release

If the GitHub push fails after the internal tag is created, retry the same approved job while its commit is still current. Tags are never moved. A public tag that already exists is accepted only when it is the head of public `main`, holds the identical exported tree and names the same source commit. If internal `_production` has advanced, start from its latest passing pipeline and follow the approval process for that commit. Do not force an older pipeline through the guard.

Pushing the approved tag starts GitHub `package.yml`, which checks the version and public-main ancestry, repeats validation, scans dependencies, packs the release, publishes that archive through npm trusted publishing and attaches it to the GitHub release. It publishes stable versions to the `latest` dist-tag and attaches them to a GitHub release. Ordinary branch pushes and pull requests do not run this workflow.

An npm version cannot be replaced. If the version already exists, the workflow compares npm's `dist.integrity` with the SHA-512 of the tested archive. A match counts as a successful retry and skips publication; a mismatch fails the job. Fix a bad release with a new version.

### First npm release

The public npm package does not exist yet, so trusted publishing cannot be attached to it. An npm organization owner must publish the first version by hand. The first publication uses the approved candidate version. That owner action is a public release in its own right and needs its own explicit approval from Sean.

1. Complete the approved GitLab release above, with the candidate version in `SDK_APPROVED_RELEASE`. The public tag starts `package.yml`, which builds and tests the package and uploads the archive as the `npm-package-<commit>` workflow artifact. Its `release` job is expected to fail at npm publication.
2. Download that exact artifact from the workflow run. Do not rebuild or repack it.
3. As an authorized owner, publish that archive interactively:

    ```bash
    npm publish <archive> --access public --tag latest
    ```

    You can also stage the archive with `--access public --tag latest` and approve the staged publish. Use the owner's npm login for this step.

4. Check the tags with `npm view @zyno-io/zynosuite-sdk dist-tags`. The `latest` dist-tag must point to the published candidate version.
5. Rerun the failed `release` job in the same workflow run, within the artifact's 14-day retention. It confirms that npm holds the tested archive and attaches it to the GitHub prerelease.
6. Configure npm trusted publishing as described in [Repository configuration](#repository-configuration), so later releases publish from `package.yml` automatically under `latest`.

## Public documentation

GitHub `docs.yml` runs on approved public tags. It uses the archived spec to generate the TypeScript reference, builds VitePress and deploys the result to [GitHub Pages](https://zyno-io.github.io/zynosuite-sdk/) at `/zynosuite-sdk/`. Internal documentation edits are checked in GitLab but remain unpublished until an approved release. Retry a failed tag workflow from its Actions run; there is no default-branch documentation deployment.

Deleting the former GitHub development repository removes its former Pages deployment too. The public docs return with the first approved release under this process. The internal source guides and GitLab CI builds remain available meanwhile.

## Share an internal build

To share an unreleased build without publishing it, create an archive in the SDK checkout:

```bash
yarn pack --out zynosuite-sdk.tgz
```

The recipient installs it in their consuming app:

```bash
npm install /path/to/zynosuite-sdk.tgz
```
