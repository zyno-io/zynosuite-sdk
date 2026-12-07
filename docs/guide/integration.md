# Integration SDK

The Tenant Integration SDK, Integration SDK for short, lets your business's own software work with its ZynoSuite data. A "tenant" is one business's account in ZynoSuite. The Integration SDK covers every operation in the published [ZynoSuite API reference](https://api-docs.zyno.app).

Use it in server-side software you control, such as a backend service, a scheduled job or a script. It uses private credentials, so it does not run in a browser.

## Which SDK do I need?

**Customer App SDK (App SDK)**

- Used by your customers.
- Runs in browsers and native apps, and on servers that render public pages.
- Sees public content and the signed-in customer's own data.
- Identifies itself with public app keys, plus the customer's CRM login.
- Start at the [Quickstart](quickstart.md).

**Tenant Integration SDK (Integration SDK)**

- Used by your own business and its systems.
- Runs on a server or in a script you control.
- Works with the business's data, as far as the credential's permissions allow.
- Identifies itself with a private API key or a staff access token.
- This page and the four after it.

A quick test: showing one customer _their own_ name is App SDK work. Searching _all_ contacts is Integration SDK work.

The two SDKs are separate entry points of the same package. Neither one imports the other, and each uses its own kind of credential.

## Install

```bash
npm install @zyno-io/zynosuite-sdk
```

The package uses ES modules and standard web APIs such as `fetch`. You can run the examples in a current Node.js release.

## Get an API key

A tenant administrator creates the key in the ZynoSuite console under **Admin → Identity & Access → API & CLI → API Keys**, where your integration will connect. If you are not a tenant administrator, ask one to create it for you. [Create an API key](integration-auth.md#create-an-api-key) has the steps.

## Make your first request

Set `ZYNO_API_KEY` in the environment where your server or script runs. This example lists the first page of active contacts.

```ts
import { createIntegrationClient, type IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

const suite: IntegrationClient = createIntegrationClient({
    auth: {
        type: 'api-key',
        getKey: () => {
            const key = process.env.ZYNO_API_KEY;
            if (!key) throw new Error('Set ZYNO_API_KEY before running this script.');
            return key;
        }
    }
});

const contacts = await suite.api.crm.contacts.list({ query: { status: 'active' } });
console.log(`Found ${contacts.length} active contacts on this page.`);
```

To connect somewhere other than the default, see [Client options](#client-options). The SDK asks for the key on each request, so `getKey` can also read from a secret manager. For staff tokens and key permissions, see [Credentials and permissions](integration-auth.md).

## Find an operation

Type `suite.api.` to see the available modules and services. For example, use `suite.api.cms.types.list()` to list CMS content types. Resources have their own namespace, such as `suite.api.crm.contacts`. OpenAPI operation IDs stay available for types like `OperationInput`. See the [ZynoSuite API reference](https://api-docs.zyno.app) for endpoint details.

Pass a single options object. Put route parameters in `path`, URL filters in `query`, documented headers in `headers` and request data in `body`. Pass an optional `signal` to cancel a request.

```ts
const contact = await suite.api.crm.contacts.create({
    body: { firstName: 'Ada', lastName: 'Lovelace' }
});

const saved = await suite.api.crm.contacts.get({
    path: { id: contact.id }
});
```

Your editor shows the required arguments and the return type. Use `OperationInput<'getCrmContactsShow'>` and `OperationResponse<'getCrmContactsShow'>` if you need to name those types in your own code. JSON responses are parsed. File responses, including CSV, return a standard `Response`.

For app-specific CMS and CRM types, use [Schema export and code generation](schemas.md).

## Client options

- `auth`: `{ type: 'api-key', getKey }` or `{ type: 'access-token', getToken, tenantId }`. Omit for public operations.
- `environment`: `'production'` or `'alpha'`. Use the environment that issued your credential. If you leave it out, alpha releases call alpha and stable releases call production.
- `timeoutMs`: how long one request may take. Default 30 seconds; at most one hour.
- `maxReadRetries`: extra attempts for failed reads, 0 to 5. Default 2.
- `maxRetryDelayMs`: the longest pause the SDK will take between attempts. Default 10 seconds; at most 60.
- `fetch`: your own `fetch` function, for tests or a proxy.
- `apiBase`: a different API address. It must be HTTPS. Local tests can use HTTP on a loopback address such as `localhost`.

[Errors, retries and cancelling](integration-errors.md) explains the timing options.

## Where it runs

| Where                                                        | Supported |
| ------------------------------------------------------------ | --------- |
| Server, scheduled job, command-line script                   | Yes       |
| Browser page or web worker                                   | No        |
| Anything else that ships to a customer, such as a native app | No        |

`createIntegrationClient` throws `INTEGRATION_BROWSER_UNSUPPORTED` when it finds a browser page or a web worker. That check exists because anything delivered to a browser can be read by whoever opens it, and an API key is a private credential for your CRM. The check is a safety net, not a guarantee. It cannot recognize every place code might ship to. Never bundle this SDK or its credentials into browser code, a worker or an app. If a web page needs CRM data, have the page call your own backend and let the backend use this SDK.

Test tools that imitate a browser, such as jsdom, trip the same check. Run Integration SDK tests in a plain server environment.

## Next

- [Credentials and permissions](integration-auth.md): API keys, staff tokens and staff-only methods.
- [Working with CRM data](integration-crm.md): contact search, notes and custom fields.
- [Files and exports](integration-files.md): contact files and CSV downloads.
- [Errors, retries and cancelling](integration-errors.md): error codes, timeouts and `AbortSignal`.
- [Integration SDK TypeScript reference](../api/integration/index.md): every export and type, generated from the source.
- [ZynoSuite API reference](https://api-docs.zyno.app): HTTP endpoints, parameters and SDK request examples.
