# ZynoSuite SDK

ZynoSuite is a business platform made of modules. Two of them matter here: the **CRM**, which holds contacts and customer logins, and the **CMS**, which holds content. This TypeScript SDK lets you build on the platform.

For HTTP endpoints, parameters and SDK request examples, see the [ZynoSuite API reference](https://api-docs.zyno.app).

## Two SDKs for two kinds of software

- **Customer App SDK** (App SDK for short). For a customer-facing website or native app, including a public website driven by CMS content. It identifies itself with public app keys, and each customer signs in with their own CRM login.
- **Tenant Integration SDK** (Integration SDK for short). For your business's own server-side software, such as a backend or a script. It manages the business's CRM data with a private API key or a staff access token. These credentials must never ship in a website or app.

If your code runs on a customer's device or renders a public page, use the App SDK. If it runs on your own server and works with the business's CRM data, use the [Integration SDK](guide/integration.md).

## Install

Install with `npm install @zyno-io/zynosuite-sdk`.

Use credentials issued where your client will connect. To connect somewhere else, see the client options for the [App SDK](guide/client.md#options) or the [Integration SDK](guide/integration.md#client-options).

## What the App SDK does

- **Login.** Customers sign in as CRM contacts and stay signed in. This needs no CMS setup.
- **Customer profile.** A signed-in customer can see and edit their own CRM contact record: profile, addresses, emails, phones, marketing preferences and approved custom fields. An administrator switches this on per app. This needs no CMS setup either.
- **CMS module** (optional):
    - public content anyone can read
    - members-only content for signed-in customers
    - records each signed-in user owns, such as favorites
    - image uploads and media display

It works in browsers and native apps, and on a server for public pages. Your app never holds staff credentials.

## Start here

For a customer-facing app:

1. [Quickstart](guide/quickstart.md): read an article, sign in and save a favorite in a browser.
2. [App setup](guide/app-setup.md): what your administrator provides.
3. [Create the client](guide/client.md): options, a login-only client and a client with CMS.

For server-side software, start at the [Integration SDK](guide/integration.md). A tenant administrator creates the API key under **Admin → Identity & Access → API & CLI → API Keys**. [Create an API key](guide/integration-auth.md#create-an-api-key) has the steps.

## CMS

- [CMS setup and typed schemas](guide/schemas.md): the schema file, generated types and schema changes.
- [Reading content](guide/content.md): public and members-only content, lists and paging.
- [Saved user data](guide/owned.md): create, edit, delete and sync a user's own records.
- [Media](guide/media.md): image uploads and short-lived media URLs.

## Login and runtime

- [Login and logout](guide/sessions.md): saved logins, login states and logout.
- [Customer profile (CRM)](guide/crm.md): the signed-in customer's own profile, contact details, preferences and custom fields.
- [Browser, native and server](guide/runtimes.md): storage for native apps and public-only server rendering.
- [Errors and retries](guide/errors.md): error codes and what to do about each.

## Integration SDK

Server-side access to the published gateway API, including CRM and CMS.

- [Integration SDK](guide/integration.md): which SDK to use, creating a client and where it runs.
- [Credentials and permissions](guide/integration-auth.md): creating an API key, staff tokens and staff-only methods.
- [Working with CRM data](guide/integration-crm.md): contacts, notes, tags, custom fields and the other resources.
- [Files and exports](guide/integration-files.md): contact files and streamed CSV exports.
- [Errors, retries and cancelling](guide/integration-errors.md): error codes, time limits and `AbortSignal`.

## Reference

- [TypeScript reference](api/index.md): every export and type in this package, in three parts: [App SDK](api/customer-app/index.md), [Integration SDK](api/integration/index.md) and [shared types](api/shared/index.md). It is generated from the package source of each approved release.

## Not supported in the App SDK

Plan around these:

- staff or tenant credentials of any kind. Use the [Integration SDK](guide/integration.md) on your own server instead.
- CRM data beyond the signed-in customer's own record: no other contacts, notes, files, tags, staff-only fields or customer administration
- confirming an additional email address, or changing the login email, from `client.crm.me`
- encrypted fields
- filtering, sorting or searching content by your own criteria
- queuing writes while offline and replaying them later
- device registration and push notifications
- server-side rendering for signed-in users
- change-only sync for public and members-only content (sync covers a user's own records)
