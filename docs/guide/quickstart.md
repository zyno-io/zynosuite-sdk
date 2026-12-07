# Quickstart

Welcome! In about fifteen minutes you will have a small browser page, built with the App SDK, that:

1. reads a public article from the CMS,
2. signs a customer in, and
3. saves a favorite for that customer.

Only need login, with no CMS content? Skip the schema steps and use the login-only client in [Create the client](client.md).

## Before you start

You need three things.

**A browser project.** Anything that compiles TypeScript modules and has an `index.html` and a `src` folder. A new Vite "vanilla TypeScript" project has the right shape. No framework is needed.

**App credentials.** Ask your ZynoSuite administrator to set your app up and send you:

- your **app key** and **publishable key**. Neither is a secret. They ship inside your page.
- confirmation that your HTTPS development address is registered for the app.
- for the CMS parts, the app's schema file, saved as `app-schema.json`. [CMS setup and typed schemas](schemas.md) explains it.

Use credentials issued where your client will connect. [App setup](app-setup.md) explains each item.

**An HTTPS address.** The ZynoSuite API accepts browser requests only from a registered HTTPS origin. On Vite's default `http://localhost` server, creating the client throws `INVALID_ORIGIN`. Develop on HTTPS, at the development URL your administrator registered.

The examples use the sample schema in this repository (`examples/app-schema.json`): a public `article` type with `title` and `body`, and a per-user `favorite` type with `name` and `state`. Your own names will differ.

## 1. Install and generate types

```bash
npm install @zyno-io/zynosuite-sdk
npx zynosuite-models app-schema.json src/zyno.generated.ts
```

The first command installs the SDK. Add `--save-exact` if you want to pin the installed version.

The second command turns your schema file into TypeScript types. Commit `src/zyno.generated.ts`, and rerun the command whenever your administrator sends a new schema file.

## 2. Add the markup

Put this in the `<body>` of `index.html`:

```html
<h1 id="title">Loading…</h1>
<p id="status"></p>
<form id="login" hidden>
    <input name="email" type="email" placeholder="Email" required />
    <input name="password" type="password" placeholder="Password" required />
    <button>Sign in</button>
</form>
<button id="save" hidden>Save a favorite</button>
<script type="module" src="/src/main.ts"></script>
```

## 3. Create the client and read an article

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

Swap in your own app key and publishable key. To connect somewhere other than the default, see [Options](client.md#options).

`cms: { schema }` turns on `client.cms`, where all content calls live.

The rest of the code goes in `src/main.ts`, in order.

```ts
// src/main.ts
import { ZynoSuiteError, type AuthState } from '@zyno-io/zynosuite-sdk/customer-app';
import { client } from './zyno.js';

const title = document.querySelector<HTMLElement>('#title')!;
const status = document.querySelector<HTMLElement>('#status')!;
const login = document.querySelector<HTMLFormElement>('#login')!;
const save = document.querySelector<HTMLButtonElement>('#save')!;

client.cms.content
    .getBySlug('article', 'getting-started')
    .then(article => {
        title.textContent = article.data.title ?? 'Untitled';
    })
    .catch(() => {
        title.textContent = 'Article not available';
    });
```

You get back `{ meta, data }`. `data` holds your fields; `meta` holds details such as `id`, `slug` and `publishedAt`. Fields are typed `string | null` because an article published before a field existed will not have it.

Public reads work before login and never send the user's saved login. `textContent` is safe for plain text; if a field holds rich text or HTML, sanitize it before inserting it into the page.

## 4. Follow the login state

The SDK keeps one login state. Draw the page from it, and treat it as the only source of truth: show signed-in UI only when the status is `authenticated`.

```ts
function render(state: AuthState): void {
    const signedIn = state.status === 'authenticated';
    status.textContent = signedIn ? `Signed in as ${state.me.contact.displayName ?? 'member'}` : `Login state: ${state.status}`;
    save.hidden = !signedIn;
    login.hidden = state.status !== 'signed-out';
}

render(client.auth.state);
client.auth.subscribe(render);

// A login is saved in the browser. Check it with the server at startup.
client.auth.restore().catch(() => {
    // Offline or a temporary server problem. The saved login is kept; call restore() again later.
});
```

With no saved login, `restore()` settles on `signed-out` and the form appears. [Login and logout](sessions.md) covers the other states.

## 5. Sign in

Users sign in with their ZynoSuite CRM contact email and password. The CRM decides whether they are right.

```ts
login.addEventListener('submit', async event => {
    event.preventDefault();
    const form = new FormData(login);
    try {
        await client.auth.signIn({ email: String(form.get('email')), password: String(form.get('password')) });
    } catch (error) {
        const wrong = error instanceof ZynoSuiteError && error.code === 'INVALID_CREDENTIALS';
        status.textContent = wrong ? 'Wrong email or password.' : 'Sign-in failed. Try again.';
    }
});
```

There is nothing to do on success: `render` runs with the new state. That is normally `authenticated`.

Occasionally `signIn` succeeds and the state is `unverified`. The login was accepted and saved, but the follow-up check of the user's profile hit a network problem. The page above then hides both the form and the save button, which is correct. Call `restore()` when the connection is back; do not ask for the password again.

The login is now saved in the browser with no time limit. Reload the page and step 4 restores it.

## 6. Save something for the user

Records of a per-user type belong to whoever is signed in. The button is only visible when the state is `authenticated`.

```ts
save.addEventListener('click', async () => {
    try {
        const created = await client.cms.owned.create('favorite', { name: 'Morning reads', state: 'active' });
        const page = await client.cms.owned.list('favorite');
        status.textContent = `Saved "${created.data.name}". The first page of your favorites has ${page.items.length} record(s).`;
    } catch {
        status.textContent = 'Could not save. Try again.';
    }
});
```

`list` returns one page, so `page.items.length` counts the records on that page, not all of the user's favorites. [Saved user data](owned.md) covers paging.

TypeScript rejects a missing `name` or a `state` other than `'active'` or `'archived'`, because the schema file says so.

## Try it

Serve the page from your registered HTTPS address and open it. You should see the article title, then the sign-in form. Sign in with a CRM contact, click **Save a favorite**, and the status line confirms the save.

If something goes wrong, the browser console usually names the error code:

- **Nothing loads, and the console shows `INVALID_ORIGIN`.** The page is not served over HTTPS. See [Browser, native and server](runtimes.md).
- **"Article not available".** Log the caught error to see its code. `INVALID_APP_CONTEXT` means the app key, publishable key or address does not match what is registered where your client connects. Check them with your administrator ([App setup](app-setup.md#when-the-details-do-not-match)). `CONTENT_NOT_FOUND` means the article is missing, unpublished or not approved for your app.
- **"Wrong email or password."** The contact must exist in the CRM and be allowed to use your app.

[Errors and retries](errors.md) lists every code.

## Next steps

- [Create the client](client.md): every option, and `client.me()`.
- [Reading content](content.md): lists, paging and members-only content.
- [Saved user data](owned.md): editing, deleting and syncing records.
- [Login and logout](sessions.md): every login state, and logout.
- [Errors and retries](errors.md): the error codes you will meet.

Building a native app or rendering on a server? Read [Browser, native and server](runtimes.md) first.
