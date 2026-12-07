# CMS setup and typed schemas

The CMS module is optional. You turn it on by giving the client a **schema**: a description of the content types and fields your app is approved to use. A login-only app can skip this page.

The same schema file can also describe the contact custom fields your app may use. That part is separate from the CMS module; see [Customer profile (CRM)](crm.md#with-a-contact-schema-names-and-types).

## 1. Get the schema file

Install `@zyno-io/zynosuite-sdk` in your project. Ask your ZynoSuite administrator for the SDK app ID and permission to **Export SDK App Schemas**. The manifest contains the CMS and CRM fields your app is allowed to use under its [access policies](app-setup.md).

```bash
npx zynosuite schema export YOUR_APP_ID --types src/zyno.generated.ts
```

Open the sign-in link, enter the code, and select the tenant that owns the SDK app. The command saves `app-schema.json` and generates the TypeScript types. Use `--output` to change the JSON destination. Omit `--types` to download just the JSON. The command replaces existing output files after an export.

For unattended builds, store an existing tenant admin API key in your CI secret store, then pass the variable's **name** with `--api-key-env ZYNO_API_KEY`. See [Create an API key](integration-auth.md#create-an-api-key).

If your administrator already gave you a JSON file, generate TypeScript locally:

```bash
npx zynosuite-models app-schema.json src/zyno.generated.ts
```

Review schema and TypeScript changes together. Regenerate both after changing the app’s fields or access policies.

## 2. Generate types

```bash
npx zynosuite-models app-schema.json src/zyno.generated.ts
```

`zynosuite-models` is installed with the SDK. The output path defaults to `zyno.generated.ts` in the current folder.

Commit both files. When the schema changes, ask for a new export, rerun the command and review the diff. Do not edit the generated file. Regenerate it instead.

## 3. Pass the schema to the client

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

The client now has `client.cms`, with four parts:

- `client.cms.content`: public content.
- `client.cms.memberContent`: members-only content.
- `client.cms.owned`: the signed-in user's own records.
- `client.cms.media`: uploads and media URLs.

Without `cms: { schema }` the client has no `cms` property at all. A schema file the SDK cannot use makes `createCustomerAppClient` throw `INVALID_SCHEMA_MANIFEST`; regenerate the file from a fresh export.

## What gets generated

For the sample schema, the generator produces these types:

```ts
export type public_articleRead = {
    title: string | null;
    body: string | null;
};
export type owned_favoriteRead = {
    name: string | null;
    state: string | null;
};
export type owned_favoriteWrite = {
    name: string;
    state?: 'active' | 'archived';
};
```

It also exports `schema`. If the schema file has a `crmContact` section, it exports `contactSchema`, `CrmContactRead` and `CrmContactWrite` as well, for `crm: { schema: contactSchema }`. You rarely need the type names, because the client works them out from the type key:

```ts
const article = await client.cms.content.get('article', id); // data is public_articleRead
await client.cms.owned.create('favorite', { name: 'Coffee' }); // checked against owned_favoriteWrite
```

A type key your app is not approved for, such as `client.cms.content.get('staff-only', id)`, is a compile error.

## Field IDs and field names

In the schema file each field has two names:

```json
{ "id": "favorite-name-id", "alias": "name", "type": "text" }
```

The **ID** is how the server stores the field, and it never changes. The **alias** is the property name you use in code. The SDK converts between them on every read and write.

ZynoSuite also keeps a display **label** for each field, shown in its own admin screens. That is presentation only and is deliberately left out of the schema file, so it never appears in your generated code.

## Why read fields are nullable

Read types add `| null` to every field, including fields that are required when saving. Choice fields read as `string`, not as a list of allowed values. That reflects real data:

- An entry saved before a field existed has no value for it.
- An entry can hold a choice that was later removed from the list.
- In a user's own records, a stored value that no longer fits the field's current type reads as `null`, so one old record does not break a whole list.

Handle `null` and unknown choices; do not silence the compiler with a cast. Dates and date-times are ISO strings, not `Date` objects.

## Write types are strict

Write types exist only for user-owned types, because those are the only records your app saves.

- A field is **required** unless the schema marks it optional or conditional. In the sample, `name` is required.
- An **optional** field has a `?` in the write type and can be left out. In the sample, `state` is optional.
- Choice fields accept only the current options.
- A property that is not in the schema is rejected.

The SDK checks these before sending and throws `MODEL_VALIDATION_FAILED` when a value does not fit. The server checks again against its current schema.

## When the schema changes

An installed app keeps the schema it was built with. Two kinds of change leave its saves working:

- **Naming and presentation changes.** An administrator renames an alias or edits a label, and the rules for what may be saved stay the same. An installed app notices neither. When you regenerate, an alias rename shows up in the diff and as compile errors where you used the old name. A label-only change shows up nowhere, because labels are not in the schema file.
- **New optional simple fields.** The new field must be optional, sit at the top level of the type, have no condition attached and hold a simple value or a list of choices: text, a number, a yes/no, one choice, several choices, a date or a date and time. Older app versions do not see it, and saving from one keeps its stored value.

A change to the rules or the shape of what may be saved makes saves from an app built on the old schema fail with `SCHEMA_CHANGED`. That includes removing a field, changing a type, making a field required, and adding a nested field, a component, a media field or a link to another entry. Regenerate, fix the compile errors and release an update.

Reading is affected differently:

- **A user's own records** stay readable, and `raw` (below) still carries everything the server holds.
- **Public content** of a changed type can stop being delivered until the administrator approves the new shape. Public reads of that type fail until then; ask them to reapprove it.

Changing a field's type creates a new field with a new ID. Data under the old ID is not converted for you; ask your administrator to migrate it.

Each entry's `meta` has `definitionId` (the version it was saved with) and `activeDefinitionId` (the current version) if you want to spot old entries.

## The untouched copy: `raw`

Entries from `client.cms.owned` carry a third property next to `meta` and `data`:

```ts
const favorite = await client.cms.owned.get('favorite', id);
favorite.data; // your typed fields
favorite.raw; // exactly what the server sent, keyed by field ID
```

`raw` can include fields your installed app does not know about yet. Store it in your local cache if you keep one, so a later app version can read those fields without downloading everything again.

Never send `raw` back in a save, and do not copy values out of it into one. [Saved user data](owned.md) explains how to build a save.

## Next

- [Reading content](content.md): how read values behave in practice.
- [Saved user data](owned.md): creating and editing records with the write types.
