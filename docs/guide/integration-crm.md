# Working with CRM data

CRM resources are under `suite.api.crm`. Start with `suite.api.crm.contacts` for contact operations and `suite.api.crm.customFields` for their custom fields. The [ZynoSuite API reference](https://api-docs.zyno.app) describes the underlying endpoints.

## Search and view contacts

```ts
const contacts = await suite.api.crm.contacts.list({
    query: { q: 'Lovelace', status: 'active' }
});

const [first] = contacts;
if (first) {
    const contact = await suite.api.crm.contacts.get({ path: { id: first.id } });
    console.log(contact.id);
}
```

For multiple pages, pass `query.skip` to continue from the number of contacts you’ve already read.

## Add a note

Route IDs go in `path`. Send what you want to change in `body`.

```ts
await suite.api.crm.notes.postCrmContactNotesCreate({
    path: { contactId },
    body: { content: 'Imported from the billing system.' }
});
```

Pass a `Blob` as the `avatar` when creating or updating a contact to upload an image. For files attached to a contact, use [Files and exports](integration-files.md).

## Contact custom fields

Get the values and use their revision when saving. The example uses `nickname` as the field ID. If another caller edits the values before you save, read the latest record and reconcile the changes before trying again.

```ts
const path = { kind: 'crmContact', entityId: contactId } as const;
const current = await suite.api.crm.customFields.getCmsEntityFieldsGetValues({ path });
if (!current.activeDefinitionId) throw new Error('Define contact fields before setting values.');

await suite.api.crm.customFields.putCmsEntityFieldsPutValues({
    path,
    body: {
        definitionId: current.activeDefinitionId,
        expectedRevision: current.revision,
        data: { ...current.data, nickname: 'Ada' }
    }
});
```

Use a staff token for changes that require a staff account, including custom-field writes, duplicate review and customer login administration. The API reference shows the access requirements for each operation. See [Credentials and permissions](integration-auth.md).
