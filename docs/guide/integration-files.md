# Files and exports

Use these examples to transfer contact attachments and download CRM exports as CSV.

## Contact files

ZynoSuite keeps file contents in separate file storage. Uploads and downloads go straight to that storage through a **signed URL**: a temporary web address that grants access to one file without any other credential. The SDK's helpers handle the signed URL for you.

The examples on this page import their types from the Integration SDK entry point:

```ts
import type { OperationInput, IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';
```

### Upload

`contactFiles.upload` takes a contact ID, a `Blob` and the file's details.

```ts
export async function attachFile(suite: IntegrationClient, contactId: string, file: Blob) {
    return suite.contactFiles.upload(contactId, file, {
        name: 'signed-waiver',
        extension: 'pdf',
        comment: 'Uploaded by the intake service.'
    });
}
```

`name` and `extension` are required. `categoryId` and `comment` are optional. The upload's content type comes from the `Blob`'s `type`; set it when you create the `Blob`.

Behind that one call are three steps:

1. Ask ZynoSuite to reserve an upload. This returns a signed URL.
2. Send the bytes to file storage at that URL.
3. Attach the finished upload to the contact.

If you need to run the steps yourself, use `suite.api.crm.uploads.postCoreUploadsUpload` to reserve the upload and `suite.api.crm.files.postCrmContactFilesCreate` to attach it. Most code should use `contactFiles.upload`.

### Download

`contactFiles.downloadContent` fetches a file's bytes and returns a standard `Response`.

```ts
export async function readFile(suite: IntegrationClient, contactId: string, fileId: string) {
    const response = await suite.contactFiles.downloadContent(contactId, fileId);
    const bytes = await response.arrayBuffer();
    return new Uint8Array(bytes);
}
```

For a large file, read `response.body` as a stream instead of loading it all at once.

`suite.api.crm.files.getCrmContactFilesDownload` returns only `{ url }`, the signed URL. Use it when something else will do the fetching. Treat that URL like a password while it lasts: do not log it or store it.

### What to know

- **Your credential never goes to file storage.** Only the signed URL is used there, and the SDK refuses to follow redirects.
- **Uploads are not retried.** If `contactFiles.upload` fails, call `suite.api.crm.files.getCrmContactFilesIndex` to see whether the file was attached, then upload again if it was not.
- **File transfers have their own time limit** of five minutes, separate from `timeoutMs`.
- **`contactFiles.upload` takes a `Blob`,** so the whole file is in memory while it uploads.
- A transfer that storage rejects throws `FILE_TRANSFER_FAILED`, with the storage status in `status`.
- Use `suite.api.crm.files.putCrmContactFilesUpdate` to change the name, comment or category, and `suite.api.crm.files.deleteCrmContactFilesDelete` to delete a file.

## CSV exports

Two methods under `suite.api.crm.exports` take the same request:

- `postCrmContactsExportPreview` tells you how many rows the export would have and whether it is allowed to run.
- `postCrmContactsExportExport` returns the CSV.

The request needs a `timezone`. `preset` chooses the columns (`'mailing'` or `'full'`), and `filters` narrows which contacts are included.

### You own the stream

The export gives you a standard `Response` as soon as the CSV starts arriving. The SDK does not read it for you. That lets you write a large export to disk or to another service piece by piece, without holding it all in memory.

It also means two things are your job:

- **Read the body to the end, or cancel it.** Until you do one or the other, the connection stays open until the time limit cuts it off.
- **Finish inside the time limit.** `timeoutMs` covers the whole download, not only the start. If reading takes longer, the stream fails with `TIMEOUT`. For big exports, create a client with a larger `timeoutMs`.

```ts
export async function exportMailingList(suite: IntegrationClient, write: (chunk: Uint8Array) => Promise<void>, signal?: AbortSignal) {
    const request: OperationInput<'postCrmContactsExportExport'>['body'] = {
        timezone: 'America/Chicago',
        preset: 'mailing',
        filters: { contact: { statuses: ['active'], hasEmail: true } }
    };
    const preview = await suite.api.crm.exports.postCrmContactsExportPreview({ body: request, signal });
    if (!preview.canExport) return false;
    const response = await suite.api.crm.exports.postCrmContactsExportExport({ body: request, signal });
    const reader = response.body?.getReader();
    if (!reader) return false;
    try {
        for (let next = await reader.read(); !next.done; next = await reader.read()) await write(next.value);
    } catch (error) {
        // You own the stream. If you stop early, cancel it so the connection is released.
        await reader.cancel().catch(() => undefined);
        throw error;
    }
    return true;
}
```

For a small export, `await response.text()` reads the whole CSV in one go and counts as reading to the end.

Other details:

- The response keeps the server's headers, including `content-disposition` with the suggested file name.
- If you pass a `signal` and abort it mid-download, the stream fails with `ABORTED`.
- An export is never retried, even though it only reads data. If it fails, start it again.
- The preview also returns `maximumRows` and `warnings`. Check them before starting a large export.

The same rules apply to the `Response` from `contactFiles.downloadContent`, except that its time limit is the fixed five minutes.

## Next

- [Errors, retries and cancelling](integration-errors.md): `TIMEOUT`, `ABORTED` and the file transfer codes.
- [Working with CRM data](integration-crm.md): the other resources.
- [Integration SDK TypeScript reference](../api/integration/index.md): the full export request type.
