# Credentials and permissions

The Integration SDK accepts two kinds of private credential. Pick one per client.

| Credential         | `auth` option                                  | Acts as                    | Best for                             |
| ------------------ | ---------------------------------------------- | -------------------------- | ------------------------------------ |
| API key            | `{ type: 'api-key', getKey }`                  | Your business              | Backends, scheduled jobs, scripts    |
| Staff access token | `{ type: 'access-token', getToken, tenantId }` | One signed-in staff member | Operations requiring a staff account |

Start with an API key. Reach for a staff token only when you need one of the [staff-only methods](#staff-only-methods).

## API key

An API key is a secret. Anyone who has it can do everything the key's [permissions](#permissions) allow. Keys and staff tokens work only in the environment that issued them.

### Create an API key

You need to be a tenant administrator. If you are not, ask one to follow these steps and give you the key.

1. Sign in to the ZynoSuite console and select the tenant the integration will work with.
2. Go to **Admin → Identity & Access → API & CLI**, or open [API & CLI](https://zyno.app/admin/iam/advanced) directly.
3. Select the **API Keys** tab, then select **New key**.
4. Enter a **Description** that names the integration.
5. Choose **Specific permissions**, then turn on the permissions the integration needs.
6. Select **Create key**.
7. Copy the key straight away. The console shows it only once.
8. Store the key in a server-side secret, such as an environment variable named `ZYNO_API_KEY`.

### Use the key

```ts
import { createIntegrationClient } from '@zyno-io/zynosuite-sdk/integration';
import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

export type SecretProvider = () => string | Promise<string>;

export function createServerClient(getKey: SecretProvider): IntegrationClient {
    return createIntegrationClient({
        auth: { type: 'api-key', getKey }
    });
}

const suite = createServerClient(() => process.env.ZYNO_API_KEY ?? '');
```

To connect somewhere other than the default, see [Client options](integration.md#client-options). `getKey` may return the key directly or return a promise, so it can read from a secret manager.

## Staff access token

A staff access token stands for one signed-in staff member. Requests made with it carry that person's permissions.

```ts
export function createStaffClient(tenantId: string, getToken: SecretProvider): IntegrationClient {
    return createIntegrationClient({
        auth: { type: 'access-token', getToken, tenantId }
    });
}
```

The SDK has **no staff login**. It cannot sign anyone in, and it cannot renew a token that has expired. Your own code gets the token and `getToken` hands over a valid one each time it is asked. Ask ZynoSuite support how your integration should obtain staff tokens.

## How the SDK treats your secret

- **It asks every time.** The provider function runs before each request, including each retry of an authenticated operation. To rotate a key or renew a token, change what the function returns; there is nothing to rebuild.
- **It keeps nothing.** The secret is not saved to disk, cached between calls or put on the client object.
- **It sends the secret to the configured API address.** The SDK refuses redirects and leaves the credential out of signed file-storage requests.
- **Errors do not contain it.** A `ZynoSuiteError` carries a code and a status, never a key, token, request body or server message.

What is left to you:

- Store the secret somewhere safe, such as an environment variable or a secret manager.
- Keep it out of source control, logs and error reports.
- Never send it to a browser or native app.

If the provider function throws, the call fails with `CREDENTIAL_PROVIDER_FAILED` and no request is made. The SDK omits the original error because it could contain a secret. If the provider returns something that cannot be a credential, such as an empty string or text with spaces, the call fails with `INVALID_INTEGRATION_AUTH`.

## Permissions

A credential can only do what ZynoSuite allows it to do. A staff token has that staff member's permissions. An API key has exactly the permissions it was issued with, and no key reaches beyond your own business's account.

Do not assume a key has full CRM access. A key is one of three kinds:

| Key setting                             | What the key can do                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| Specific permissions                    | Use the permissions you select, within your tenant’s access.                                |
| Specific permissions with none selected | Every CRM call is denied.                                                                   |
| All permissions                         | Use every permission available to the tenant, except operations that require a staff token. |

When you [create a key](#create-an-api-key), turn on the smallest set of permissions your integration needs. A key for a nightly export does not need to delete contacts.

ZynoSuite checks permissions on every request. When a credential is not allowed to do something, the call throws a `ZynoSuiteError` with `status` 403. The SDK does not know your permissions ahead of time, so it cannot warn you earlier. If a call that should work returns 403, ask a tenant administrator to check what the key or staff member may do.

## Staff-only methods

Check each operation's access requirements in the [ZynoSuite API reference](https://api-docs.zyno.app). For example, reviewing CRM duplicates or administering customer logins requires a staff account. For operations that explicitly exclude a credential type in the API contract, the SDK throws `INTEGRATION_CREDENTIAL_REQUIRED` before reading your secret. The server enforces account and permission checks on every authenticated request.

Public operations use only the headers you pass for that call. For interactive schema exports, the [schema CLI](schemas.md) uses ZynoAuth approval with a one-time code.

## Next

- [Working with CRM data](integration-crm.md): the staff-only methods in context.
- [Errors, retries and cancelling](integration-errors.md): every credential-related error code.
- [Integration SDK](integration.md): overview and client options.
