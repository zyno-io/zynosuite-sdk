# Development and contributions

Development, planning, issues and merge requests live in the private [ZynoSuite SDK GitLab project](https://git.s24.dev/signal24/products/zyno/zynosuite-sdk). Team members should clone that repository and open MRs against `main` there.

The GitHub repository contains approved public releases only. Pull requests and issues are disabled there. Contact ZynoSuite support for access or to report a problem.

See [RELEASING.md](RELEASING.md) for checks and the explicit release approval process. Merges to `main` publish an internal npm preview. A protected stable tag on `main` approves a public release.

## What lives where

- `src/customer-app/` is the Customer App SDK (App SDK) entry point, published as `@zyno-io/zynosuite-sdk/customer-app`. Its CMS module is in `src/customer-app/cms.ts`.
- `src/index.ts` is the root entry point. It exports shared errors and types only, and no client factory.
- `src/customer-app/crm.ts` is the App SDK's customer profile module, `client.crm.me`.
- `src/integration/` is the Tenant Integration SDK (Integration SDK) entry point, published as `@zyno-io/zynosuite-sdk/integration`. It is server-side only and has its own transport, credentials and operation allowlist. Neither entry point imports the other.
- `yarn openapi:generate` regenerates both SDK contracts under `src/generated/` using the live gateway. Reviewed paths and credentials stay in source control. The exact gateway input is archived in each approved public release. [Release preparation](RELEASING.md#prepare-a-release)
- `examples/` holds the compile-checked samples. `yarn examples:check` generates `examples/contact.generated.ts` from `examples/contact-app-schema.json`, and `examples/customer-crm.ts` imports its schema and types from that file. Do not hand-edit generated example files.
- `.gitlab-ci.yml` and `plans/` are internal. A public release is a curated export of listed paths, not a copy of this repository, so they never reach GitHub. A new top-level file is published only after it is added to `publicPaths` in `scripts/mirror-approved-release.mjs`.
- Authored guides are in `docs/guide/`. `docs/api/` and `docs/.vitepress/dist/` are build output generated in CI; never commit them.

## Writing documentation

- Document only what the package does today. Every code sample should match the compile-checked files in `examples/`. Do not document or export a module before it is implemented.
- Say on each page which SDK it is for. Integration SDK pages must never suggest putting a private credential in a browser, worker or app.
- Use the full names once, then the short ones: Customer App SDK (App SDK) and Tenant Integration SDK (Integration SDK).
- ZynoSuite is the platform. CRM and CMS are modules of it. Login-only apps need no CMS schema, so introduce schemas in the CMS guides.
