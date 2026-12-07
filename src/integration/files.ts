import type { IntegrationRequestOptions, IntegrationTransport, OperationInput, OperationResponse } from './transport.js';

type FileMetadata = Omit<OperationInput<'postCrmContactFilesCreate'>['body'], 'uploadId'>;

/** Multi-step transfers for CRM contact attachments. */
export interface ContactFiles {
    /** Upload to signed file storage, then attach the file to the contact. */
    upload(
        contactId: string,
        file: Blob,
        metadata: FileMetadata,
        options?: IntegrationRequestOptions
    ): Promise<OperationResponse<'postCrmContactFilesCreate'>>;
    /** Open a signed download. Read the response body to the end or cancel it. */
    downloadContent(contactId: string, id: string, options?: IntegrationRequestOptions): Promise<Response>;
}

export function createContactFiles(transport: IntegrationTransport): ContactFiles {
    return {
        async upload(contactId, file, metadata, options = {}) {
            const { signal } = options;
            const allocated = await transport.operation('postCoreUploadsUpload', {
                body: { type: 'crmFile', size: file.size, contentType: file.type || 'application/octet-stream' },
                signal
            });
            await transport.signedRequest(allocated.uploadInfo.url, 'PUT', file, allocated.uploadInfo.headers, options);
            return transport.operation('postCrmContactFilesCreate', { path: { contactId }, body: { ...metadata, uploadId: allocated.id }, signal });
        },
        async downloadContent(contactId, id, options = {}) {
            const signed = await transport.operation('getCrmContactFilesDownload', { path: { contactId, id }, signal: options.signal });
            return transport.signedRequest(signed.url, 'GET', undefined, {}, options);
        }
    };
}
