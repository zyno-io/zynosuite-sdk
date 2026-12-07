# Releasing the package and documentation

The private [ZynoSuite SDK GitLab project](https://git.s24.dev/signal24/products/zyno/zynosuite-sdk) is the source of truth. All development branches, issues, planning and merge requests stay there. The [GitHub repository](https://github.com/zyno-io/zynosuite-sdk) receives approved releases only, with pull requests and issues disabled.

Open SDK merge requests against protected `main` in GitLab. Creating a protected stable version tag on a commit on `main` approves a public release.

## Install an internal preview

The `main` pipeline builds the SDK against the alpha gateway. After validation and the dependency scan, it publishes `<base>-alpha.<pipeline IID>` to [internal npm](https://npm.s24.dev/) under the `alpha` dist-tag. Authenticate with the internal registry before installing:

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

A stable tag such as `v0.1.1` starts the release pipeline. The pipeline reads the production gateway spec and checks the SDK against it. The tag specifies the npm version.

Preparation regenerates the Integration SDK from all published gateway operations and the App SDK from the reviewed browser operations. The job archives the original OpenAPI bytes with the source commit, candidate version and checksums. The candidate expires after 14 days.

For local development, `yarn openapi:generate` refreshes `src/generated/` from the live gateway. Set `SDK_RELEASE_CHANNEL` to try the other environment or pass a saved gateway JSON file to reproduce a result. The generated file set and the SDK's built documentation stay out of the development repository.

The npm archive includes `dist/api-reference-examples.json` and the naming function in `scripts/gateway-names.mjs`. The SDK compiles its TypeScript examples and checks the requests they send. The API reference uses the same naming function to derive SDK method names from OpenAPI.

The generator derives resource namespaces from OpenAPI tags. For a dotted Suite tag such as `suiteCrm.contacts`, it uses the entire module name before the dot and the entire controller name after it. It strips the matching HTTP verb, module, and controller prefix from the operation ID, then uses the remaining action. The complete action `Index` becomes `list`, and `Show` becomes `get`. An operation with a different prefix keeps its full ID.

For an exception, set `x-zyno-sdk-path` on the operation to a dotted path relative to `suite.api`, such as `crm.contacts.delete`. Operation IDs remain the keys for request and response types.

## Repository configuration

GitLab `main` disallows direct pushes and force pushes. Merge requests require a passing pipeline. Protect tags matching `v*` and allow only Maintainers to create them. The `publish_github_release` job runs on protected stable tags that point to a commit on `main`.

Release credentials are project variables restricted to protected refs and the `github-release` environment:

- `GITHUB_RELEASE_SSH_KEY_B64`: a masked, base64-encoded private deploy key with write access to this GitHub repository only.
- `GITHUB_RELEASE_KNOWN_HOSTS`: reviewed GitHub SSH host keys, used with strict host checking. The public mirror uses SSH and the repository key even if the runner has other GitHub credentials.

The pipeline reads the GitLab tag and `main` to verify the release. A repository deploy key gives it write access to the GitHub mirror. Key rotation and repository administration are Maintainer tasks.

The public repository is recreated empty during migration. It contains no development branches or source until the first approved release. If it ever needs recreating again, create `zyno-io/zynosuite-sdk` as an empty public repository, disable issues and pull requests, restore the deploy key and release environments, and then resume an approved release. Do not seed it with the private default branch or use `git push --mirror`.

Set GitHub Pages to GitHub Actions deployment. Create `release` and `github-pages` environments and allow the Pages environment to deploy tags matching `v*`. Once the package exists on npm, configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `@zyno-io/zynosuite-sdk` with GitHub Actions: repository `zyno-io/zynosuite-sdk`, workflow `package.yml`, environment `release`. Set up the connection before the next approved release. npm requires a successful publish through the connection within two days of setup. The first version needs an owner step; see [First npm release](#first-npm-release). No long-lived npm token belongs in either repository or CI.

The npm repository metadata points to the public release mirror for GitHub provenance. That does not make GitHub a development repository.

## Approve and publish a version

1. Confirm the approved commit is on GitLab `main` and has passed CI.
2. Create an unused stable version tag in GitLab on that commit, for example `v0.1.1`.
3. The tag pipeline prepares and tests the SDK with the production OpenAPI spec. It verifies the source commit and spec checksum before exporting.
4. GitLab fast-forwards GitHub `main` when the export advances its source and version. It pushes the public tag separately to start GitHub Actions. A tag for an older commit or version is mirrored on its own.
5. GitHub Actions builds and tests the SDK from the archived spec. The current release publishes to npm under `latest` and deploys the SDK docs. A backfilled release publishes to npm under `backfill`.

### What reaches GitHub

GitHub does not receive the internal commit or its history. The job exports a curated source tree as one new commit:

- **Contents.** The curated tree defined by `publicPaths` in the mirror script, plus the candidate version in `package.json` and its `release/manifest.json` and `release/openapi.json.gz`. Those two release files identify and reproduce the exact build input.
- **Parent.** Exports that advance public `main` use its previous release commit as their parent. The first release and standalone backfilled releases have no parent. The export contains only approved public files and history.
- **Message.** `Release v<version>`, authored as `ZynoSuite SDK Release`, with a `Source-Commit:` trailer that names the internal commit.

The same version name is tagged twice, and both tags come from the same approved release:

| Tag           | Repository | Points at                                                           |
| ------------- | ---------- | ------------------------------------------------------------------- |
| Internal `v*` | GitLab     | The approved source commit on `main`                                |
| Public `v*`   | GitHub     | The export commit, whose `Source-Commit:` trailer names that source |

The two tags have different commit IDs by design. To trace a public release to its source, read the trailer on the public tag, or look up the internal tag of the same name.

### Retry a failed release

If the GitHub push fails, retry `publish_github_release` in the original tag pipeline while the prepared artifact is available. When `main` already points to that export, the retry pushes the tag by itself. If the tag already exists, the retry verifies its source and tree, regardless of where `main` points.

Pushing the approved tag starts GitHub `package.yml`. It checks the tag against the archived release, repeats validation, scans dependencies, packs the release, and attaches the tested archive to the GitHub release after npm publication.

An npm version cannot be replaced. If the version already exists, the workflow compares npm's `dist.integrity` with the SHA-512 of the tested archive. A match counts as a successful retry and skips publication; a mismatch fails the job. Fix a bad release with a new version.

### First npm release

The public npm package does not exist yet, so trusted publishing cannot be attached to it. An npm organization owner must publish the first version by hand. The first publication uses the approved candidate version. That owner action is a public release in its own right and needs its own explicit approval from Sean.

1. Create the approved stable tag in GitLab. The public tag starts `package.yml`, which builds and tests the package and uploads the archive as the `npm-package-<commit>` workflow artifact. Its `release` job is expected to fail at npm publication.
2. Download that exact artifact from the workflow run. Do not rebuild or repack it.
3. As an authorized owner, publish that archive interactively:

    ```bash
    npm publish <archive> --access public --tag latest
    ```

    You can also stage the archive with `--access public --tag latest` and approve the staged publish. Use the owner's npm login for this step.

4. Check the tags with `npm view @zyno-io/zynosuite-sdk dist-tags`. The `latest` dist-tag must point to the published candidate version.
5. Rerun the failed `release` job in the same workflow run, within the artifact's 14-day retention. It confirms that npm holds the tested archive and attaches it to the GitHub release.
6. Before approving the next release, configure npm trusted publishing as described in [Repository configuration](#repository-configuration).

## Public documentation

GitHub `docs.yml` runs on approved public tags and deploys the export at the head of public `main`. It uses the archived spec to generate the TypeScript reference, builds VitePress and deploys the result to [GitHub Pages](https://zyno-io.github.io/zynosuite-sdk/) at `/zynosuite-sdk/`. Internal documentation edits are checked in GitLab but remain unpublished until an approved release. Retry a failed tag workflow from its Actions run; there is no default-branch documentation deployment.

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
