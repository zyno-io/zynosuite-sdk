# Create the client

One function creates the App SDK client: `createCustomerAppClient`. Every client has login and the customer's own CRM profile. You choose whether it also includes the CMS module.

## Where to import from

```ts
import { createCustomerAppClient, ZynoSuiteError, type AuthState } from '@zyno-io/zynosuite-sdk/customer-app';
```

`@zyno-io/zynosuite-sdk/customer-app` has everything an app needs: the client function, the session stores, `ZynoSuiteError` and all the types.

The package root, `@zyno-io/zynosuite-sdk`, exports only the shared `ZynoSuiteError` class and types. It has no function that creates a client. Your generated schema file imports its types from it; you can otherwise ignore it.

## A login-only client

If your app has no CMS content, pass your keys and nothing else. No schema file is involved. "Login-only" means no CMS module; the client can still sign users in and work with their CRM profile.

```ts
// src/zyno.ts
import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';

export const client = createCustomerAppClient({
    appKey: 'example-app',
    publishableKey: 'example-publishable-key',
    runtime: 'browser'
});
```

```ts
import { ZynoSuiteError } from '@zyno-io/zynosuite-sdk/customer-app';
import { client } from './zyno.js';

// At startup: check any saved login with the server.
await client.auth.restore().catch(() => {
    // Offline or a temporary server problem. A saved login is kept.
});

if (client.auth.state.status === 'signed-out') {
    try {
        await client.auth.signIn({ email: 'ada@example.com', password: 'their password' });
    } catch (error) {
        if (error instanceof ZynoSuiteError && error.code === 'INVALID_CREDENTIALS') {
            console.log('Wrong email or password.');
        } else {
            throw error;
        }
    }
}

const state = client.auth.state;
if (state.status === 'authenticated') {
    console.log(`Hello, ${state.me.contact.displayName ?? 'member'}`);
}
```

This client has `auth`, `me()`, `crm`, `namespace` and `dispose()`. It has **no `cms` property**: TypeScript rejects `client.cms`, and the property does not exist at runtime either.

[Login and logout](sessions.md) covers every login state, and logout.

## The customer's CRM profile: `client.crm`

Every client has `client.crm.me`. A signed-in customer can use it to see and edit their own contact record: profile, addresses, emails, phones, marketing preferences and custom fields.

```ts
const profile = await client.crm.me.get();
await client.crm.me.update({ firstName: 'Ada' });
```

It needs a login, and an administrator must switch CRM access on for your app first. It does not need the CMS module. [Customer profile (CRM)](crm.md) covers all of it, including the optional `crm: { schema }` option for typed custom fields.

## A client with CMS

To read content or save user records, add `cms: { schema }`. The `schema` comes from a file you generate; see [CMS setup and typed schemas](schemas.md).

```ts
// src/zyno.ts
import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';
import { schema } from './zyno.generated.js';

export const client = createCustomerAppClient({
    appKey: 'example-app',
    publishableKey: 'example-publishable-key',
    runtime: 'browser',
    cms: { schema }
});
```

This client has everything above, plus:

- `client.cms.content`: public content. See [Reading content](content.md).
- `client.cms.memberContent`: members-only content.
- `client.cms.owned`: the signed-in user's own records. See [Saved user data](owned.md).
- `client.cms.media`: uploads and media URLs. See [Media](media.md).

Create one client and share it. Login and `client.crm` are the same either way: one `auth`, one saved login.

## Options

Required:

- `appKey`: your app key.
- `publishableKey`: your publishable key.

Usually set:

- `runtime`: `'browser'`, `'native'` or `'server'`. If you leave it out, the SDK picks `'browser'` when it finds a browser page and `'server'` otherwise. Native apps must set it.
- `cms`: `{ schema }`, to turn on the CMS module.
- `crm`: `{ schema }`, to get named, typed contact custom fields. Optional, and independent of `cms`. See [Customer profile (CRM)](crm.md#with-a-contact-schema-names-and-types).

Only to connect somewhere other than the default:

- `environment`: `'production'` or `'alpha'`. Use the one that issued your keys. If you leave it out, alpha releases call alpha and stable releases call production. See [Environments](app-setup.md#environments).

Native apps and servers:

- `origin`: the registered HTTPS origin. Required outside a browser; a browser always uses the page's own address.
- `store`: where a login is saved. Required for login in a native app. Not allowed on a server. See [Browser, native and server](runtimes.md).

Tuning, all optional:

- `timeoutMs`: time limit for each request. Default 30 seconds, at most 2 minutes.
- `uploadTimeoutMs`: time limit for sending an uploaded file. Default 5 minutes, at most 1 hour.
- `maxReadRetries`: automatic retries for reads. Default 2, from 0 to 5.
- `maxRetryDelayMs`: the longest pause the SDK will wait before a retry. Default 10 seconds, at most 60.
- `fetch`: your own `fetch` function, mainly for tests.
- `apiBase`: a different API address. Leave it out unless ZynoSuite support tells you otherwise.

`createCustomerAppClient` checks these straight away and throws a `ZynoSuiteError` if something is unusable, for example `INVALID_ORIGIN` or `INVALID_APP_CONFIGURATION`. [Errors and retries](errors.md) lists the codes.

## Who is signed in: `client.me()`

```ts
const me = await client.me();

me.appUserId; // string: this user's ID in your app
me.crmContactId; // string: their CRM contact ID
me.contact.displayName; // string | null
me.contact.firstName; // string | null
me.contact.lastName; // string | null
me.contact.company; // string | null
```

That is the whole result. It is a short summary of who is signed in: there is no email, phone or address in it, and it cannot be edited. For the customer's full, editable profile use `client.crm.me`; see [Customer profile (CRM)](crm.md).

`me()` needs a saved login and throws `AUTHENTICATION_REQUIRED` without one. When the login state is `authenticated`, the same data is already in `client.auth.state.me`, with no extra request.

## Clean up: `client.dispose()`

`dispose()` stops the client listening for login changes and removes your `auth.subscribe` listeners. Call it when you throw a client away, for example in tests or when a single-page app tears down.

It does not log the user out. The saved login stays on the device.

## `client.namespace`

`namespace` is the name the saved login is stored under. It is built from the API address, the environment, your app key, your publishable key and the origin, so two apps, or two environments of one app, never share a login.

It does not identify the user. Do not use it by itself as a cache key for one user's data.

## Next

- [Login and logout](sessions.md)
- [Customer profile (CRM)](crm.md)
- [CMS setup and typed schemas](schemas.md)
- [Browser, native and server](runtimes.md)
