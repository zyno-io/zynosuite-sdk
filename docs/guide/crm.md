# Customer profile (CRM)

`client.crm.me` lets a signed-in customer see and edit their own CRM contact record: name, addresses, emails, phone numbers, marketing consent and custom fields.

It is part of every App SDK client. It needs a login, and an administrator must [turn it on](#ask-your-administrator-to-turn-it-on) for your app. It does not need the CMS module or a schema file.

Use an app, keys and contacts from the same environment. See [Environments](app-setup.md#environments).

```ts
import { client } from './zyno.js';

const profile = await client.crm.me.get();
profile.firstName; // string | null
```

The examples on this page use the `client` from [Create the client](client.md). Any client works, with or without `cms: { schema }`.

## What it covers

| Part                         | Methods                                            |
| ---------------------------- | -------------------------------------------------- |
| `client.crm.me`              | `get`, `update`                                    |
| `client.crm.me.addresses`    | `list`, `create`, `update`, `remove`, `setPrimary` |
| `client.crm.me.emails`       | `list`, `create`, `update`, `remove`, `setPrimary` |
| `client.crm.me.phones`       | `list`, `create`, `update`, `remove`, `setPrimary` |
| `client.crm.me.preferences`  | `get`, `update`                                    |
| `client.crm.me.customFields` | `get`, `update`                                    |

Every method acts on the signed-in customer's own contact. There is no way to name another contact: the server takes the contact from the login.

Every method needs a saved login and throws `AUTHENTICATION_REQUIRED` without one. Every method accepts `{ signal }` as its last argument to cancel the request.

## Ask your administrator to turn it on

CRM access is **off for every app until an administrator turns it on**. The setting is called the app's CRM access policy (`crmAccess`). Until it is saved, every call on this page fails with `CRM_ACCESS_DENIED`.

The policy has a separate switch for each area. Tell your administrator which ones your app needs:

| Area          | Read switch          | Write switch                                                   |
| ------------- | -------------------- | -------------------------------------------------------------- |
| Profile       | `profileRead`        | `profileWriteFields`: a list of the fields the app may change  |
| Addresses     | `addressesRead`      | `addressesWrite`                                               |
| Emails        | `emailsRead`         | `emailsWrite`                                                  |
| Phones        | `phonesRead`         | `phonesWrite`                                                  |
| Preferences   | `preferencesRead`    | `preferencesWrite`                                             |
| Custom fields | `customFieldReadIds` | `customFieldWriteIds`: lists of the individual fields approved |

Good to know:

- Write access always needs the matching read access.
- A call to an area that is switched off fails with `CRM_ACCESS_DENIED`. **The customer stays signed in.** Only the CRM call failed.
- A policy change applies to the very next request. Nobody has to sign in again.
- The policy does not change who can sign in. Login works exactly as described in [Login and logout](sessions.md), and a saved login still lasts until the customer logs out or the server ends it.

## Profile

```ts
const profile = await client.crm.me.get();

profile.id; // string: the CRM contact ID
profile.displayName; // string | null
profile.firstName; // string | null
profile.lastName; // string | null
profile.company; // string | null
profile.birthdate; // string | null, as YYYY-MM-DD
```

To change it, send only the fields you want to change. A field you leave out keeps its value. `null` clears a field.

```ts
const updated = await client.crm.me.update({ firstName: 'Ada', birthdate: '1990-04-23' });
```

- The editable fields are `firstName`, `lastName`, `company` and `birthdate`, and only the ones your administrator listed in `profileWriteFields`.
- Sending a field the app may not change fails with `CRM_ACCESS_DENIED` and changes nothing, including the allowed fields in the same call.
- `displayName` cannot be edited from an app. A display name set by staff is kept. If the contact has none, ZynoSuite builds one from the name.
- Text values hold at most 255 characters. A bad value, such as a date that does not exist, fails with `VALIDATION_FAILED`.

`client.me()` still exists and is a different thing: a short summary that needs no CRM access policy. See [Create the client](client.md#who-is-signed-in-client-me).

## Addresses, emails and phones

The three lists work the same way.

```ts
import type { ISdkCrmAddressInput } from '@zyno-io/zynosuite-sdk/customer-app';

const addresses = await client.crm.me.addresses.list();

const address: ISdkCrmAddressInput = {
    type: 'home',
    typeCustom: null,
    street1: '1 Example Street',
    street2: null,
    city: 'Austin',
    state: 'TX',
    zip: '78701',
    country: 'US'
};
const added = await client.crm.me.addresses.create(address);

const saved = await client.crm.me.addresses.update(added.id, { ...address, city: 'Dallas' });
await client.crm.me.addresses.setPrimary(saved.id);
await client.crm.me.addresses.remove(saved.id);
```

Rules for all three:

- **`list()` returns at most 200 entries**, in a stable order, as a plain array. There is no paging. A contact cannot hold more than 200 of each kind: `create` fails with `CONTACT_POINT_LIMIT` at that point.
- **`update` replaces the whole entry.** Send every property again, not just the changed one.
- **`primary`** is `true` on the contact's primary entry. The first address a contact gets becomes primary by itself. `setPrimary(id)` chooses another.
- **An unconfirmed email or phone cannot be primary.** A new or changed email or phone is unconfirmed, and `setPrimary` on it fails with `CONTACT_POINT_UNCONFIRMED` (409). See [Emails](#emails) and [Phones](#phones).
- **Removing the primary entry leaves no primary.** Nothing else is promoted. Call `setPrimary` if the customer should have one.
- `remove` and `setPrimary` return `{ ok: true }`.
- An ID that is not one of this customer's current entries fails with `CONTACT_POINT_NOT_FOUND`.
- Adding an email or phone the customer already has fails with `CONTACT_POINT_EXISTS`.

### IDs can change: use the one in the response

Some addresses and emails are in use by another record, such as an order. ZynoSuite does not edit those in place, so the old record keeps what it referred to. Instead it saves your change as a **new entry with a new `id`**, and the old one drops out of the list.

So after `addresses.update` or `emails.update`, always carry on with the `id` from the response. Do not reuse the one you passed in, and refresh any list you have cached.

```ts
const saved = await client.crm.me.addresses.update(oldId, address);
selectedAddressId = saved.id; // may differ from oldId
```

Phone IDs do not change on update.

### Addresses

- `create` and `update` need **every** property: `type`, `typeCustom`, `street1`, `street2`, `city`, `state`, `zip` and `country`. Send `null` for a part that does not apply.
- `type` is `'home'`, `'work'` or `null`. `typeCustom` is an optional label of your own.
- `country` is a two-letter uppercase code such as `'US'`, or `null`.
- Each entry also has `isVerified`. Staff-side processes set it, and any edit by the customer resets it to `false`.

### Emails

```ts
const emails = await client.crm.me.emails.list();
const login = emails.find(email => email.loginEmail);

const extra = await client.crm.me.emails.create({ email: 'ada.work@example.com', type: 'work' });
extra.unconfirmed; // true
```

- **The login email is off limits here.** The entry with `loginEmail: true` is the address the customer signs in with. `update` and `remove` on it fail with `LOGIN_EMAIL_REQUIRES_VERIFICATION`. Hide the edit and delete buttons for that entry. Your administrator can move a login to another email on the customer's behalf.
- **Additional emails are unconfirmed.** A new email, or one whose address you change, has `unconfirmed: true`. There is no way yet for a customer to confirm an additional email from an app, so it stays that way. Changing only `type` keeps the current status.
- **An unconfirmed email is contact information only.** It cannot be used to sign in. ZynoSuite leaves it out of identity matching, so it never links this customer to another contact or record. It cannot become the primary email: `setPrimary` fails with `CONTACT_POINT_UNCONFIRMED` (409).
- `setPrimary` changes which email the contact record shows as primary. It does not change the login email.
- `type` is `'home'`, `'work'` or `null`, and may be left out.

### Phones

```ts
const phone = await client.crm.me.phones.create({ phone: '(512) 555-0123', type: 'cell' });
phone.phone; // '+15125550123'
```

- Common formats are accepted. The number is stored in international form, so show the value from the response. A number ZynoSuite cannot understand fails with `VALIDATION_FAILED`.
- **New and changed numbers are unconfirmed.** The response has `unconfirmed: true` for a new phone, or one whose number you change. There is no way yet for a customer to confirm a phone from an app.
- **An unconfirmed phone is contact information only.** ZynoSuite leaves it out of identity matching, and it cannot become the primary phone: `setPrimary` fails with `CONTACT_POINT_UNCONFIRMED` (409).
- `extension` and `type` are optional. `type` is `'home'`, `'work'`, `'cell'`, `'fax'` or `null`. Both are cleared if you leave them out of an `update`.

## Marketing preferences

```ts
const { marketingOptOut } = await client.crm.me.preferences.get();
```

`marketingOptOut` has three values, and they mean different things:

- `true`: the customer opted out of marketing.
- `false`: the customer was asked and did not opt out.
- `null`: the customer has never been asked.

Treat `null` as "no answer yet", not as agreement.

```ts
await client.crm.me.preferences.update({ marketingOptOut: true });
```

`update` takes exactly that one property. Send `null` only to return to "never asked".

## Custom fields

Your business can add its own fields to contacts, such as a nickname or a membership level. An app sees only the fields an administrator approved for it, one by one, and can change only those approved for writing.

```ts
const fields = await client.crm.me.customFields.get();

fields.data; // the approved values
fields.revision; // number: goes back with the next save
fields.activeDefinitionId; // string | null: the version of the field list in use
fields.definitionId; // string | null: the version the values were last saved with
```

This result is simpler than a CMS entry: there is no `meta` object and no `raw` copy.

You can work with custom fields in two ways.

### Without a schema: field IDs

With no extra setup, `data` is keyed by **field ID** and the values are untyped (`Record<string, unknown>`). Ask your administrator for the IDs.

```ts
const fields = await client.crm.me.customFields.get();
const nickname = fields.data['contact-nickname-id']; // unknown

if (fields.activeDefinitionId) {
    await client.crm.me.customFields.update({
        definitionId: fields.activeDefinitionId,
        expectedRevision: fields.revision,
        data: { 'contact-nickname-id': 'AJ' }
    });
}
```

### With a contact schema: names and types

For readable names and checked types, use the schema file. This is the same file, and the same command, as for the CMS module; see [CMS setup and typed schemas](schemas.md).

1. Ask your administrator to approve the contact custom fields for your app, then export the schema file. When custom fields are approved, the file has a `crmContact` section.
2. Generate the code:

    ```bash
    npx zynosuite-models app-schema.json src/zyno.generated.ts
    ```

3. The generated file now also exports `contactSchema`, plus the types `CrmContactRead` and `CrmContactWrite`. Pass `contactSchema` to the client:

    ```ts
    // src/zyno.ts
    import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';
    import { contactSchema } from './zyno.generated.js';

    export const client = createCustomerAppClient({
        appKey: 'example-app',
        publishableKey: 'example-publishable-key',
        runtime: 'browser',
        crm: { schema: contactSchema }
    });
    ```

`crm: { schema }` and `cms: { schema }` are independent. Use either, both or neither. An app with no CMS content can pass only `crm`, and its client still has no `cms` property.

If the schema file has no `crmContact` section, the generated file has no `contactSchema` export. That means no custom fields are approved for reading yet.

For this sample section of a schema file:

```json
{
    "crmContact": {
        "key": "contact",
        "typeId": "example-contact-type",
        "definitionId": "example-contact-definition",
        "schemaDigest": "example-contact-digest",
        "fields": [
            { "id": "contact-nickname-id", "alias": "nickname", "type": "text", "optional": true },
            {
                "id": "contact-topics-id",
                "alias": "topics",
                "type": "multiSelect",
                "options": [{ "value": "news" }, { "value": "offers" }],
                "optional": true
            },
            {
                "id": "contact-membership-id",
                "alias": "membership",
                "type": "enum",
                "options": [{ "value": "standard" }, { "value": "gold" }]
            }
        ],
        "writeFieldIds": ["contact-nickname-id", "contact-topics-id"]
    }
}
```

the generator writes:

```ts
export type CrmContactRead = {
    nickname: string | null;
    topics: Array<string> | null;
    membership: string | null;
};
export type CrmContactWrite = {
    nickname?: string | null;
    topics?: Array<'news' | 'offers'> | null;
};
```

With the schema, the SDK converts between field IDs and names for you:

- **Reads use the field names**, and every field can be `null`. A field with no stored value reads as `null`, and so does a stored value that no longer fits the field's type.
- **Choices read as plain `string`**, not as a fixed list. A contact can hold a choice that was later removed. Handle values you do not recognize.
- **Writes are strict.** `CrmContactWrite` has only the writable fields. Read-only fields, such as `membership` above, are not in it. Choice fields accept only the current options, and `null` clears an optional field. The SDK checks the value before sending and throws `MODEL_VALIDATION_FAILED` if it does not fit.
- **Only the writable fields you include are sent.** Nothing else leaves the device.

Contact custom fields are unconditional scalar fields: text, a number, a yes/no, one choice, several choices, a date or a date and time. Each is either optional or required. Dates are ISO strings.

### Saving: `update`

```ts
import { contactSchema } from './zyno.generated.js';

const current = await client.crm.me.customFields.get();

const saved = await client.crm.me.customFields.update({
    definitionId: contactSchema.type.definitionId,
    expectedRevision: current.revision,
    data: { nickname: 'AJ' } // topics is not sent, so it keeps its value
});
saved.revision; // the new revision, for the next save
```

`update` changes only the fields you send:

- **`data` is a partial set.** Send the writable fields you want to change. A field you leave out keeps its value.
- **`null` clears an optional field.** `null` for a required field fails validation.
- **Everything else is kept.** Fields the app can read but not write, and fields it cannot see at all, such as staff-only fields, keep their values.
- **Build the write value on purpose.** Do not spread `current.data` into `data`: read values can hold retired choices, and read-only fields are not accepted.

A partial save is checked as strictly as a full one. Two values guard every save, however few fields it sends:

- `expectedRevision` is the `revision` from your last read. If staff or another device saved in between, the save is refused instead of overwriting their change.
- `definitionId` names the version of the field list you built against. With a schema, pass `contactSchema.type.definitionId`. Without one, pass `activeDefinitionId` from the last read.

When a save is refused:

- **`WRITE_CONFLICT`** (409): the values changed since you read them. Call `get()` again, show the customer the fresh values and let them save again with the new `revision`.
- **`SCHEMA_CHANGED`** (409): `definitionId` is not the current field list. With a contact schema, the SDK also raises this itself on `get` and on `update`: regenerate and release an update. Without a schema, call `get()` again and use the new `activeDefinitionId`.
- **`CRM_SCHEMA_APPROVAL_REQUIRED`** (403): staff changed the field list and the app has not been approved again. See [When the field list changes](#when-the-field-list-changes).
- **`MODEL_VALIDATION_FAILED`**: the SDK rejected the value before sending.
- **`VALIDATION_FAILED`** (400): the server rejected the save. Causes include a field the app may not write, a value that does not fit its field, and more than 64 KiB of custom field values on one contact.

`update` is sent once and never retried automatically. If it times out, read again before trying anything else.

#### When your values are fine but the save still fails

The server checks the whole record, not only the fields you sent. It combines your values with the stored ones, including fields the app cannot see, then validates the result.

So a save can fail with `VALIDATION_FAILED` because of a field that is hidden from the app: for example a required staff-only field that is empty on this contact, or a hidden value that no longer fits its field. The error does not name the field.

The app cannot repair this. Do not guess at hidden field IDs or send values for fields outside your approval; they are rejected. Tell the customer the profile could not be saved, and ask your ZynoSuite staff to correct that contact's record or the field list.

### When the field list changes

The approval your administrator gave is tied to one version of the contact field list. When staff change that list, by adding, removing or changing any contact custom field:

1. Custom field calls stop working. `get` and `update` both fail with `CRM_SCHEMA_APPROVAL_REQUIRED` (403). Profile, addresses, emails, phones and preferences are not affected.
2. An administrator reviews the new list and approves the app again.
3. From then on:
    - an app **without** a contact schema works again once it reads the new `activeDefinitionId`. A save that still sends the old `definitionId` fails with `SCHEMA_CHANGED`; call `get()` again.
    - an app **with** a contact schema gets `SCHEMA_CHANGED` until you export the schema file again, regenerate and release an update.

Plan field changes with your administrator, so that an app update is ready when the approval is renewed.

Changing only which fields the app may read or write does not need a new version of the field list, and the server applies it on the next request. There is no `SCHEMA_CHANGED` in this case. If write access to a field was removed, a save that still sends that field fails with `VALIDATION_FAILED`. Export the schema file again, regenerate and release an update: your generated types describe the old approval until you do.

## Errors

These join the codes in [Errors and retries](errors.md). None of them ends the login.

- `CRM_ACCESS_DENIED`: this area, or this field, is not switched on for the app. Ask your administrator.
- `CRM_SCHEMA_APPROVAL_REQUIRED`: the contact field list changed and the app's custom field access must be approved again. Custom field reads and saves both fail until then.
- `CONTACT_NOT_FOUND`: the customer's contact is no longer active.
- `CONTACT_POINT_NOT_FOUND`: the ID is not one of this customer's current addresses, emails or phones. Refresh the list.
- `CONTACT_POINT_EXISTS`: the customer already has that email or phone.
- `CONTACT_POINT_LIMIT`: the contact already has 200 of that kind.
- `CONTACT_POINT_UNCONFIRMED` (409): `setPrimary` named an unconfirmed email or phone. Only a confirmed one can be primary.
- `LOGIN_EMAIL_REQUIRES_VERIFICATION`: the login email cannot be changed or removed here.
- `VALIDATION_FAILED`: the server rejected a value. For custom fields, see [When your values are fine but the save still fails](#when-your-values-are-fine-but-the-save-still-fails).
- `WRITE_CONFLICT`, `SCHEMA_CHANGED`, `MODEL_VALIDATION_FAILED`: see [Saving](#saving-update).
- `INVALID_SCHEMA_MANIFEST`: thrown by `createCustomerAppClient` when `crm.schema` is not a usable generated contact schema. Regenerate it.

Reads are retried automatically as described in [Errors and retries](errors.md#what-the-sdk-retries-for-you). Writes are sent once.

## Not available from an app

`client.crm.me` is self-service for one customer. These are not part of the App SDK:

- notes, files, tags and any other staff-only data on the contact
- staff-only custom fields, and any custom field not approved for the app
- other contacts, searching contacts, or any customer administration
- changing or confirming the login email, or confirming an additional email or phone
- editing the display name

Software your business runs on its own server can do these with the [Integration SDK](integration.md).

## Next

- [Login and logout](sessions.md): the login every call on this page needs.
- [Errors and retries](errors.md): the shared error codes and retry rules.
- [CMS setup and typed schemas](schemas.md): the schema file and the generator.
