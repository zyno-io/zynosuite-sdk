# Errors, retries and cancelling

When an Integration SDK call fails, it throws a `ZynoSuiteError`. Decide what to do from its `code` and `status`.

```ts
import { ZynoSuiteError } from '@zyno-io/zynosuite-sdk/integration';
import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

export async function contactOrNull(suite: IntegrationClient, id: string, signal?: AbortSignal) {
    try {
        return await suite.api.crm.contacts.get({ path: { id }, signal });
    } catch (error) {
        if (error instanceof ZynoSuiteError && error.status === 404) return null;
        throw error;
    }
}
```

A `ZynoSuiteError` has:

- `code`: a stable name, such as `INTEGRATION_CREDENTIAL_REQUIRED`.
- `status`: the HTTP status, or `0` when there was no response.
- `retryAfterSeconds`: set when the server said how long to wait.

It never contains your credential, the request, or the server's error message. That makes `code` and `status` safe to log. It also means the SDK cannot show you the server's explanation, so go by the code and status.

This page applies to the Integration SDK. The App SDK uses the same error class but some different codes; see its [Errors and retries](errors.md) page.

## Errors from ZynoSuite

When ZynoSuite answers with an error:

- If the answer includes an error code, that becomes `code`.
- Otherwise `code` is `HTTP_` plus the status, such as `HTTP_403` or `HTTP_404`.

Common statuses:

| `status` | Usual meaning                                               | What to do                                   |
| -------- | ----------------------------------------------------------- | -------------------------------------------- |
| 400      | The data sent was not accepted                              | Fix the request                              |
| 401      | The key or token was not accepted, or the token has expired | Check the credential; renew the staff token  |
| 403      | The key or staff member lacks the permission for this       | Ask your administrator about permissions     |
| 404      | No such record                                              | Treat as "not found"                         |
| 409      | The record changed, or the request conflicts with its state | Read it again, then decide                   |
| 429      | Too many requests                                           | Wait for `retryAfterSeconds`, then try again |
| 5xx      | ZynoSuite had a problem                                     | Try again later                              |

## Errors raised before a request is sent

The SDK checks some things itself. These fail immediately, with `status` `0`.

When you create the client:

- `INTEGRATION_BROWSER_UNSUPPORTED`: the client was created in a browser page or a web worker. Move the code to a server.
- `INVALID_INTEGRATION_AUTH`: `auth` is missing or has an unknown `type`.
- `INVALID_ENVIRONMENT`: `environment` is not `'production'` or `'alpha'`.
- `INVALID_API_BASE`: `apiBase` is invalid. Use HTTPS, or HTTP on a loopback address for local tests.
- `INVALID_TRANSPORT_OPTIONS`: `timeoutMs`, `maxReadRetries` or `maxRetryDelayMs` is out of range.

When you make a call:

- `INTEGRATION_CREDENTIAL_REQUIRED`: the operation requires a credential accepted by its API contract.
- `CREDENTIAL_PROVIDER_FAILED`: your `getKey` or `getToken` function threw or rejected. If it was still running when the time limit passed or you cancelled, the call fails with `TIMEOUT` or `ABORTED` instead.
- `INVALID_INTEGRATION_AUTH`: your provider returned something that cannot be a credential, such as an empty string.
- `INVALID_PATH_PARAMETER`: an ID is empty or contains a slash or other character that cannot be an ID. This usually means the wrong variable was passed.
- `INVALID_QUERY`: a list filter holds something other than text, a number or true/false.
- `INVALID_REQUEST_BODY`: the data cannot be turned into JSON.
- `INVALID_MULTIPART_BODY`: a `Blob` was passed somewhere other than a contact's `avatar`.

## Connection and response problems

- `NETWORK_ERROR`: no usable response from ZynoSuite. It could not be reached, or it answered with a redirect, which the SDK refuses to follow.
- `TIMEOUT`: the call took longer than `timeoutMs`, counting the wait for your credential function, or a file transfer took longer than its five-minute limit.
- `ABORTED`: your own `AbortSignal` cancelled the call.
- `INVALID_RESPONSE`: ZynoSuite's answer was not in the expected form. Report it with the method name and SDK version.
- `FILE_TRANSFER_FAILED`: file storage rejected an upload or download, or could not be reached. `status` holds the storage status when there was one.
- `INVALID_UPLOAD_URL`, `INVALID_UPLOAD_HEADERS`: the file storage address or headers that ZynoSuite supplied, for an upload or a download, failed the SDK's safety checks. Report it.

## What the SDK retries for you

**Reads are retried. Nothing else is.**

A read is a GET request: `list`, `get`, `getDefinition`, `status`, `history` and similar methods. By default the SDK makes up to two extra attempts (`maxReadRetries`, 0 to 5) in these cases:

- **No response** because of a network failure. The SDK pauses briefly, a little longer each time.
- **A 429, 502, 503 or 504.** If the server says how long to wait, the SDK waits that long. If not, it takes the same short pause.

The SDK will not wait longer than `maxRetryDelayMs` (10 seconds by default). When the server asks for more than that, the error is thrown with `retryAfterSeconds` set, and the waiting is up to you. The short pauses start at a tenth of a second and stay under two seconds, so they only matter if you set `maxRetryDelayMs` lower than that: an error response whose pause would exceed the limit is thrown instead of retried.

A `TIMEOUT` is not retried, even for a read.

**Anything that changes data is never retried:** `create`, `update`, `remove`, `merge`, the bulk methods, file uploads and the rest. Exports and the file storage part of a download are not retried either. This is on purpose. If a write fails with `NETWORK_ERROR` or `TIMEOUT`, ZynoSuite may or may not have applied it, and sending it again could create a second contact or note. Read the record to see what happened before you try again.

To turn retries off, create the client with `maxReadRetries: 0`.

## Time limits

Each attempt may take up to `timeoutMs` (30 seconds by default, one hour at most). The limit covers the whole attempt: the SDK calls your `getKey` or `getToken` function at the start of each one, and the time it takes counts. If the function has not answered when the limit passes, the call fails with `TIMEOUT` and no request is sent.

The SDK stops waiting, but it cannot stop your function. An asynchronous lookup may still finish later on its own. The SDK ignores that late result or error, and never sends the credential anywhere. Give a slow secret-store lookup its own timeout if it must not keep running.

For a CSV export the limit runs until you finish reading the file; see [Files and exports](integration-files.md#you-own-the-stream). File uploads and downloads have a fixed five-minute limit.

## Cancelling a call

Every method accepts `{ signal }` as its last argument. Abort the signal and the call fails with `ABORTED`. This works while your credential function is running, while a request is in flight and during a pause between retries. As with a timeout, a credential lookup that is already running is not stopped; its late result is ignored.

```ts
const controller = new AbortController();
const pending = suite.api.crm.contacts.list({ query: { q: 'lovelace' }, signal: controller.signal });
controller.abort();
await pending; // throws ZynoSuiteError with code 'ABORTED'
```

Cancelling a write has the same uncertainty as a timeout: the request may already have reached ZynoSuite. Check before repeating it.

## Next

- [Credentials and permissions](integration-auth.md): staff-only methods and 403s.
- [Files and exports](integration-files.md): streams and their time limits.
- [Integration SDK](integration.md): where the timing options are set.
