# Browser, native and server

The same App SDK client runs in three kinds of environment. They differ in how the SDK learns your app's registered address and where a login is saved.

- **Browser** (`runtime: 'browser'`): uses the page's own address and built-in login storage. Everything works.
- **Native app** (`runtime: 'native'`): you pass `origin` and a `store`. Everything works.
- **Server** (`runtime: 'server'`): you pass `origin`. No logins; public CMS content only.

If you leave `runtime` out, the SDK picks `'browser'` when it finds a browser page and `'server'` otherwise. Native apps must set it.

The examples below include `cms: { schema }`. Leave it out for a login-only app; nothing else changes.

## Browser

The browser attaches the page's real address to every request, and that address must be the one registered for your app. You cannot override it. The registered address is always an HTTPS origin, so on a page served from plain `http://localhost`, creating the client throws `INVALID_ORIGIN`. Develop on an HTTPS URL your administrator has registered.

Logins are saved in the browser's local storage, and the SDK uses the browser's Web Locks feature so that several tabs cannot overwrite each other's changes. If either is missing or blocked, as in some private modes and older browsers, public content still works. The login state is `storage-unavailable` and sign-in throws `SESSION_STORAGE_UNAVAILABLE`. The SDK does not fall back to something less safe.

## Native apps

A native app has no page address, so pass the HTTPS origin your administrator registered for it. It also has no browser storage, so pass a `store` that saves the login in the platform's secure storage.

```ts
import { createCustomerAppClient, type SessionStore } from '@zyno-io/zynosuite-sdk/customer-app';
import { schema } from './zyno.generated.js';

export function createNativeClient(store: SessionStore) {
    return createCustomerAppClient({
        appKey: 'example-app',
        publishableKey: 'example-publishable-key',
        runtime: 'native',
        origin: 'https://example.app',
        cms: { schema },
        store
    });
}
```

Without `origin`, creating the client throws `ORIGIN_REQUIRED`. Without a `store`, the client still reads public content, but the login state is `storage-unavailable` and sign-in throws `SESSION_STORAGE_UNAVAILABLE`.

### The store contract

You write the `SessionStore` for your platform. The SDK does not supply secure storage or locking for native apps. This is the shape, as the package declares it:

```ts
interface StoredSession {
    state: 'active' | 'pending-revocation';
    secret: string;
    session: ISdkCustomerSession;
}

interface SessionTransaction {
    read(): Promise<StoredSession | null>;
    write(value: StoredSession | null): Promise<void>;
}

interface SessionStore {
    read(namespace: string): Promise<StoredSession | null>;
    withLock<T>(namespace: string, action: (transaction: SessionTransaction) => Promise<T>): Promise<T>;
    subscribe?(namespace: string, listener: () => void): () => void;
}
```

Import these types from the package; do not copy them. `namespace` is the client's `namespace` string: use it as the storage key. `read` returns `null` when nothing is saved, and writing `null` inside the lock deletes the record. The optional `subscribe` lets the SDK notice changes made by another client instance.

The saved record includes the login secret. Treat it like a password: keep it in the platform's encrypted storage only, and never log it or send it anywhere.

A correct store meets four requirements:

- **Durable.** A write that has returned is still there after the app restarts. Logins have no time limit, so users expect to stay signed in. Use the platform's encrypted storage.
- **One callback at a time.** `withLock(namespace, action)` runs the whole `action`, including its reads, its writes and the server calls in between, before any other client in your app can start its own for that namespace. "Any other client" includes other screens, background tasks and app extensions. Separate get, set and remove calls with no lock around them are not safe: a sign-in and a logout could overwrite each other.
- **Checks what it reads.** Do not parse the saved text and return it as a `StoredSession` with a type cast; a cast checks nothing. Inspect the parsed value first. At minimum, confirm what the built-in browser store confirms: `state` is `'active'` or `'pending-revocation'`, `secret` is a non-empty string, `session.phase` is `'authenticated'`, `session.principal` is present and `session.sessionId` is a string.
- **Tells damaged data apart from a store it cannot reach.** These are two different failures:
    - _Damaged data._ The store returned a value, but it is not valid JSON or fails the checks above. Throw `new ZynoSuiteError('SESSION_STORAGE_CORRUPT')`. Only this code makes the record eligible for the explicit discard with `forgetPendingLogout()`; see [Login and logout](sessions.md).
    - _Store unavailable._ The value could not be read or written right now: the device is locked, the keychain refused access or an I/O call failed. Let that error through as it is. Never report it as corrupt and never delete the saved login because of it. The login is still there, and the app can try again once storage is reachable.

A failed write must throw. The SDK relies on that: if a new login cannot be saved, it asks the server to end that login instead of leaving one the device cannot keep track of.

### For tests only: `MemorySessionStore`

```ts
import { MemorySessionStore } from '@zyno-io/zynosuite-sdk/customer-app';
```

The package exports `MemorySessionStore` for tests and prototypes. It is **not durable**: the user is signed out whenever the app restarts, and an unfinished logout is forgotten too. Do not ship it.

`BrowserSessionStore` is exported from the same place. A browser client uses it automatically, so you rarely need to create one.

## Server rendering

On a server the SDK reads public CMS content and nothing else. Signed-in server rendering is not supported.

```ts
import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';
import { schema } from './zyno.generated.js';

export async function renderArticleTitle(slug: string): Promise<string> {
    const client = createCustomerAppClient({
        appKey: 'example-app',
        publishableKey: 'example-publishable-key',
        runtime: 'server',
        origin: 'https://example.app',
        cms: { schema }
    });
    const article = await client.cms.content.getBySlug('article', slug);
    return article.data.title ?? 'Untitled';
}
```

What works and what does not:

- `client.cms.content` works: `get`, `getBySlug` and `list`.
- Passing a `store` throws `AUTHENTICATED_SSR_UNSUPPORTED` when the client is created.
- Sign-in, `restore()`, `logout()`, `client.me()`, `client.cms.memberContent`, `client.cms.owned`, uploads and `resolveMember` throw `AUTHENTICATED_SSR_UNSUPPORTED` when called.
- `auth.state` is always `signed-out`.

Keep in mind:

- **No user logins on the server.** Pages for signed-in users should load their data in the browser after the page arrives.
- **All visitors share your server's request allowance.** ZynoSuite sees every request as coming from your server. Cache rendered public pages for a short time and handle `RATE_LIMITED`.
- **Do not put media URLs in server-rendered HTML.** They expire within minutes, long before a cached page does. Resolve them in the browser; see [Media](media.md).
- **Escape what you render,** as you would for any text from a database.

## Next

- [Login and logout](sessions.md): how the saved login behaves.
- [Media](media.md): short-lived media URLs.
