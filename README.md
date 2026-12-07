# ZynoSuite SDK

TypeScript SDK for ZynoSuite, a business platform made of modules such as the CRM (contacts and customer logins) and the CMS (content). This package contains two SDKs:

- **Customer App SDK** (App SDK for short): for customer-facing websites and native apps, including public websites driven by CMS content. Customers sign in with their CRM login.
- **Tenant Integration SDK** (Integration SDK for short): for a business's own server-side software, such as a backend or a scheduled script. It exposes every operation in the published [ZynoSuite API reference](https://api-docs.zyno.app), subject to the credential's permissions.

Both SDKs ship in this one package as separate entry points. Most of this page covers the App SDK. The Integration SDK has [its own section](#integration-sdk).

For HTTP endpoints, parameters and SDK request examples, see the [ZynoSuite API reference](https://api-docs.zyno.app).

## What the App SDK does

- signs customers in with their ZynoSuite CRM account and keeps them signed in
- lets a signed-in customer see and edit their own CRM profile, contact details, marketing preferences and approved custom fields, once an administrator turns that on
- shows published CMS content to anyone, with no login
- shows members-only content to signed-in customers
- lets each signed-in user create, edit and sync records of their own, such as favorites
- uploads images and displays approved media

Login and the customer's CRM profile work by themselves. The CMS features are one optional module that you turn on by passing a schema.

The package is ESM, has no framework dependency and uses standard `fetch`. The App SDK runs in browsers, in native apps (you supply the secure storage) and on a server for public content.

## Install

```bash
npm install @zyno-io/zynosuite-sdk
```

Add `--save-exact` if you want to pin the installed version.

## Get credentials

Use credentials issued where your client will connect. To connect somewhere else, see the client options for the [App SDK](docs/guide/client.md#options) or the [Integration SDK](docs/guide/integration.md#client-options).

- **App SDK:** ask your ZynoSuite administrator for an **app key** and a **publishable key**, and to register your site's HTTPS address for the app. None of these is a secret. See [App setup](docs/guide/app-setup.md).
- **Integration SDK:** a tenant administrator creates a private **API key** in the ZynoSuite console under **Admin → Identity & Access → API & CLI → API Keys**. Store it in a server-side secret, such as `ZYNO_API_KEY`. [Create an API key](docs/guide/integration-auth.md#create-an-api-key) has the steps.

## Login only

```ts
import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';

const client = createCustomerAppClient({
    appKey: 'example-app',
    publishableKey: 'example-publishable-key',
    runtime: 'browser'
});

await client.auth.signIn({ email: 'ada@example.com', password: 'correct horse battery staple' });
const me = await client.me();
console.log(me.contact.displayName); // string | null
```

This client has `auth`, `me()`, `crm` and `dispose()`. It has no `cms` property.

## The customer's own CRM profile

Every client has `client.crm.me`, with or without CMS. It works on the signed-in customer's own contact record and nobody else's.

```ts
const profile = await client.crm.me.get();
await client.crm.me.update({ firstName: 'Ada' });

const emails = await client.crm.me.emails.list();
await client.crm.me.preferences.update({ marketingOptOut: true });
```

The customer profile is off until an administrator switches CRM access on for your app, area by area. Until then these calls fail with `CRM_ACCESS_DENIED`, and the customer stays signed in. See [Customer profile (CRM)](docs/guide/crm.md).

## With CMS content

Export the content types and fields your app can use, then pass the generated models as `cms: { schema }`. Get your app ID from your ZynoSuite administrator.

```bash
npx zynosuite schema export YOUR_APP_ID --types src/zyno.generated.ts
```

Open the sign-in link, enter the code and choose your tenant. If you already have `app-schema.json`, run `npx zynosuite-models app-schema.json src/zyno.generated.ts`. [Schema export and code generation](docs/guide/schemas.md) covers both workflows.

```ts
import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';
import { schema } from './zyno.generated.js';

const client = createCustomerAppClient({
    appKey: 'example-app',
    publishableKey: 'example-publishable-key',
    runtime: 'browser',
    cms: { schema }
});

const article = await client.cms.content.getBySlug('article', 'getting-started');
console.log(article.data.title); // string | null
```

TypeScript checks `'article'` and `title` against your schema file, so a typo is a compile error.

## Integration SDK

The Integration SDK runs on your server and covers the published gateway API. Start with `suite.api.crm` for contacts or `suite.api.cms` for content and schemas. Give it a function that returns your private API key. The SDK calls the function for each request and never stores the key.

```ts
import { createIntegrationClient } from '@zyno-io/zynosuite-sdk/integration';
import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

export type SecretProvider = () => string | Promise<string>;

export function createServerClient(getKey: SecretProvider): IntegrationClient {
    return createIntegrationClient({
        auth: { type: 'api-key', getKey }
    });
}

export async function findContacts(suite: IntegrationClient, search: string) {
    return suite.api.crm.contacts.list({ query: { q: search, status: 'active' } });
}
```

Create the client with your key, for example `createServerClient(() => process.env.ZYNO_API_KEY ?? '')`.

- Use it in server-side code only. It refuses to start in a browser page or web worker. Keep your API key in server-side code.
- An API key can do only what its permissions allow. Turn on only the permissions your integration needs when you create the key.
- For operations that require a staff account, supply a ZynoAuth access token and the tenant ID.
- The SDK retries reads automatically. It sends anything that changes data once.

Start at the [Integration SDK guide](docs/guide/integration.md).

## Entry points

- `@zyno-io/zynosuite-sdk/customer-app`: `createCustomerAppClient`, the session stores, `ZynoSuiteError` and every App SDK type. App code can import everything from here.
- `@zyno-io/zynosuite-sdk/integration`: `createIntegrationClient`, `ZynoSuiteError` and every Integration SDK type. Server code can import everything from here.
- `@zyno-io/zynosuite-sdk`: the shared `ZynoSuiteError` class and types only. It has no client factory.

## Documentation

- [Quickstart](docs/guide/quickstart.md): read content, sign a user in and save a record in a browser.
- [App setup](docs/guide/app-setup.md): what to ask your administrator for.
- [Create the client](docs/guide/client.md): options, login-only and CMS clients.
- [Customer profile (CRM)](docs/guide/crm.md): the signed-in customer's profile, addresses, emails, phones, preferences and custom fields.
- [All guides](docs/index.md): CMS content, typed schemas, saved user data, media, login, native and server use, and errors.
- [Integration SDK](docs/guide/integration.md): server-side access to the published gateway API. Then [credentials and permissions](docs/guide/integration-auth.md), [CRM data](docs/guide/integration-crm.md), [files and exports](docs/guide/integration-files.md) and [errors and retries](docs/guide/integration-errors.md).

The [documentation site](https://zyno-io.github.io/zynosuite-sdk/) is built from the latest approved release. It adds a TypeScript reference that lists every export and type in the package. If the site is not available, read the guides in `docs/`.

## Development and releases

Development and merge requests live in the private [GitLab project](https://git.s24.dev/signal24/products/zyno/zynosuite-sdk). GitHub contains approved public releases only. Internal merges do not update GitHub, npm or the documentation site. Public releases are published to npm under `latest`. See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance.

## Working on this repository

You do not need anything in this section to use the package from npm.

Repository tooling uses Node 26 and Yarn through Corepack. Node 26 does not bundle Corepack, so install it first.

```bash
npm install --global corepack
corepack enable
yarn install --immutable
yarn check
yarn lint
yarn format:check
```

`yarn check` runs the type check, tests, example checks, documentation build and package verification.

SDK builds generate both SDK contracts from the live OpenAPI spec for the selected environment. Each approved release tag archives that spec, and the release's npm package and SDK docs are built from it. The TypeScript reference and built site are generated in CI and never committed.

### Install from source

This takes two steps in two different directories.

First, in this SDK checkout, after the setup above, build a package archive:

```bash
yarn pack --out zynosuite-sdk.tgz
```

Then, in the app that will use the SDK, install that archive:

```bash
npm install /path/to/zynosuite-sdk.tgz
```

Do not run the install command in the SDK checkout. That would make the SDK depend on itself.

Publishing is a separate, approved step. See [RELEASING.md](RELEASING.md).

[Development and issues](https://git.s24.dev/signal24/products/zyno/zynosuite-sdk) · [Public releases](https://github.com/zyno-io/zynosuite-sdk/releases) · MIT License.
