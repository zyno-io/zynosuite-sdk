import { createIntegrationClient, ZynoSuiteError } from '@zyno-io/zynosuite-sdk/integration';
import type { IntegrationClient, OperationInput } from '@zyno-io/zynosuite-sdk/integration';

export function createServerClient(getKey: () => string | Promise<string>): IntegrationClient {
    return createIntegrationClient({ auth: { type: 'api-key', getKey } });
}

export function findContacts(suite: IntegrationClient, search: string) {
    return suite.api.crm.contacts.list({ query: { q: search, status: 'active' } });
}

export function listCmsTypes(suite: IntegrationClient) {
    return suite.api.cms.types.list();
}

export async function createContact(suite: IntegrationClient) {
    const contact = await suite.api.crm.contacts.create({
        body: { firstName: 'Ada', lastName: 'Lovelace', emails: [{ email: 'ada@example.com', type: 'work' }] }
    });
    await suite.api.crm.notes.postCrmContactNotesCreate({
        path: { contactId: contact.id },
        body: { content: 'Imported from the billing system.' }
    });
    return contact;
}

export async function contactOrNull(suite: IntegrationClient, id: string, signal?: AbortSignal) {
    try {
        return await suite.api.crm.contacts.get({ path: { id }, signal });
    } catch (error) {
        if (error instanceof ZynoSuiteError && error.status === 404) return null;
        throw error;
    }
}

export function attachFile(suite: IntegrationClient, contactId: string, file: Blob) {
    return suite.contactFiles.upload(contactId, file, { name: 'signed-waiver', extension: 'pdf' });
}

export async function exportMailingList(suite: IntegrationClient, signal?: AbortSignal) {
    const body: OperationInput<'postCrmContactsExportExport'>['body'] = {
        timezone: 'America/Chicago',
        preset: 'mailing',
        filters: { contact: { statuses: ['active'], hasEmail: true } }
    };
    const preview = await suite.api.crm.exports.postCrmContactsExportPreview({ body, signal });
    if (!preview.canExport) return;
    return suite.api.crm.exports.postCrmContactsExportExport({ body, signal });
}

// Check that generated signatures enforce documented paths and CMS inputs.
export function checkTypes(suite: IntegrationClient) {
    // @ts-expect-error The required id belongs in path.
    void suite.api.crm.contacts.get({});
    // @ts-expect-error CMS type keys are strings.
    void suite.api.cms.types.get({ path: { key: 1 } });
    // @ts-expect-error An unknown filter is rejected by the generated query type.
    void suite.api.crm.contacts.list({ query: { customerStatus: 'active' } });
}
