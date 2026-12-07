# App setup

Before your code can do anything, a ZynoSuite administrator registers your app and decides what it may access. This page lists what to ask for.

## What every app needs

- **App key.** The name of your app in ZynoSuite, such as `example-app`.
- **Publishable key.** A key tied to your app and to the web addresses allowed to use it.
- **Registered site.** Your site's exact origin, such as `https://www.example.com`, added to the app.

Ask for these where your client will connect. See [Environments](#environments).

None of these is a secret. They ship inside your app, where anyone can read them. They tell ZynoSuite which app is calling. They do not prove who the user is, and they do not keep content private.

Never put staff logins, staff tokens or secret keys in your app. The App SDK does not need them and has no option that accepts them.

### The registered origin

An origin is the scheme, host and port of an address, with no path and no trailing slash: `https://www.example.com`, or `https://dev.example.com:5173`.

- It must be HTTPS.
- `https://example.com` and `https://www.example.com` are different origins. So are two ports on the same host.
- The address you develop on counts too. A page served from plain `http://localhost` cannot create a client: `createCustomerAppClient` throws `INVALID_ORIGIN`. Ask your administrator to register an HTTPS development URL.

In a browser the SDK uses the page's real address, so the page must be served from the registered origin exactly. Native apps and servers pass the registered address themselves; see [Browser, native and server](runtimes.md).

### Environments

Apps, keys, registered sites and CRM contacts belong to the ZynoSuite environment where they were created. Use credentials issued where your client will connect:

- Ask your administrator to register the app there and send its app key and publishable key.
- Have your HTTPS development address registered for that app.
- Sign in with contacts that exist in that CRM.

Keys from one environment do not work in another. To connect somewhere other than the default, set the `environment` option; see [Options](client.md#options).

## For login

Users sign in as contacts in the ZynoSuite CRM. Ask your administrator for two things:

- **A login policy for your app.** It turns customer login on and chooses the options: password login, email code login, account creation and password recovery. Without one, sign-in throws `AUTHENTICATION_DISABLED`.
- **Access for the right contacts.** Whether a contact may use your app is a separate permission from having a CRM login.

A login-only app needs nothing else. It needs no schema file. See the login-only example in [Create the client](client.md).

## For the customer's CRM profile

A signed-in customer can see and edit their own contact record through `client.crm.me`. This is off until an administrator saves a **CRM access policy** for your app. Ask for:

- **The areas your app needs**, each for reading or for reading and writing: profile, addresses, emails, phones and marketing preferences.
- **The profile fields customers may edit**: any of first name, last name, company and birthdate.
- **The contact custom fields your app may read, and which of those it may change**, if it uses any. For typed custom fields, also ask for a schema file exported after that approval.

Until the policy is saved, these calls fail with `CRM_ACCESS_DENIED`. Login is not affected. [Customer profile (CRM)](crm.md) has the details.

## For CMS content

CMS access is off until someone approves it. There are three kinds:

- **Public.** Anyone on the internet can read it. The administrator approves each type and each field within it.
- **Members-only.** Signed-in CRM contacts can read it. Needs a login policy, plus the types members may read.
- **User-owned.** Only the signed-in user can read and save it. Needs a login policy, plus the types users may save.

Any of these also needs a **schema file**: a JSON list of the content types and fields your app may use. [CMS setup and typed schemas](schemas.md) explains how to get it and what to do with it.

Worth knowing when you talk to your administrator:

- **Public means world-readable.** Tying the key to your site's address stops other websites from calling the API in a browser. It does not stop someone from copying approved content.
- **Approval is tied to the type's current shape.** If a public type's fields change later, public delivery of that type can stop until the administrator approves it again.
- **Media is approved separately.** Each image or video size your app may display publicly needs its own approval. See [Media](media.md).
- **Older apps need one switch for saving.** If your app existed before this SDK, the administrator must turn off its older write method (`legacyMutationsEnabled: false`). Until then, saves fail with `LEGACY_MUTATIONS_ENABLED`. Plan the switch around older app versions still in use.

## When the details do not match

If the app key, publishable key or address does not match what is registered, requests fail with `INVALID_APP_CONTEXT`. The error does not say which of the three was wrong. Check all three, and the environment, with your administrator.

## Next

- [Create the client](client.md): turn these details into a client.
- [Customer profile (CRM)](crm.md): if customers manage their own details.
- [CMS setup and typed schemas](schemas.md): if your app uses CMS content.
- [Login and logout](sessions.md): if your app signs users in.
