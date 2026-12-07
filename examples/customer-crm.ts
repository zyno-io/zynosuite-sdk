import { createCustomerAppClient, ZynoSuiteError } from '@zyno-io/zynosuite-sdk/customer-app';
import type { GeneratedContactSchema, ISdkCrmAddressInput } from '@zyno-io/zynosuite-sdk/customer-app';

import { contactSchema as generatedContactSchema } from './contact.generated.js';
import type { CrmContactRead, CrmContactWrite } from './contact.generated.js';
export type ContactSchema = GeneratedContactSchema<CrmContactRead, CrmContactWrite>;

// CRM self-service needs a login and nothing else: no `cms: { schema }`.
// Replace these public configuration values with the app's staff-approved values.
export function createProfileClient(contactSchema: ContactSchema = generatedContactSchema) {
    return createCustomerAppClient({
        environment: 'alpha',
        appKey: 'example-app',
        publishableKey: 'example-publishable-key',
        runtime: 'browser',
        crm: { schema: contactSchema }
    });
}
export type ProfileClient = ReturnType<typeof createProfileClient>;

export async function renameCustomer(client: ProfileClient, firstName: string, lastName: string) {
    // Send only the fields to change. A field staff did not make editable rejects the whole call.
    const profile = await client.crm.me.update({ firstName, lastName });
    return profile.displayName; // string | null; staff own the display name.
}

export async function saveShippingAddress(client: ProfileClient, id: string | null, address: ISdkCrmAddressInput) {
    const saved = id ? await client.crm.me.addresses.update(id, address) : await client.crm.me.addresses.create(address);
    // An address used by another record is replaced, not edited. Keep the ID from the response, not the one sent.
    await client.crm.me.addresses.setPrimary(saved.id);
    return saved.id;
}

export async function addBackupEmail(client: ProfileClient, email: string) {
    try {
        const added = await client.crm.me.emails.create({ email });
        return added.unconfirmed; // true: there is no way yet to confirm an additional email.
    } catch (error) {
        if (error instanceof ZynoSuiteError && error.code === 'CONTACT_POINT_EXISTS') return null;
        throw error;
    }
}

export async function setMarketingOptOut(client: ProfileClient, optedOut: boolean) {
    // null means "never asked". Only send it to return to that state.
    const saved = await client.crm.me.preferences.update({ marketingOptOut: optedOut });
    return saved.marketingOptOut;
}

export async function saveNickname(client: ProfileClient, contactSchema: ContactSchema, nickname: string) {
    const current = await client.crm.me.customFields.get();
    return client.crm.me.customFields.update({
        definitionId: contactSchema.type.definitionId,
        expectedRevision: current.revision,
        data: { nickname }
    });
}

// Without a contact schema the same calls work with field IDs and untyped values.
export async function readRawCustomFields() {
    const client = createCustomerAppClient({ appKey: 'example-app', publishableKey: 'example-publishable-key', runtime: 'browser' });
    const current = await client.crm.me.customFields.get();
    return current.data['contact-nickname-id']; // unknown
}

// Contract checks: aliases and choices come from the contact schema.
async function typeContractOnly(client: ProfileClient, contactSchema: ContactSchema) {
    const current = await client.crm.me.customFields.get();
    // @ts-expect-error Fields outside the approved contact schema do not exist.
    void current.data.staffNotes;
    const base = { definitionId: contactSchema.type.definitionId, expectedRevision: current.revision };
    // @ts-expect-error Read-only fields are not part of the write type.
    await client.crm.me.customFields.update({ ...base, data: { membership: 'gold' } });
    // @ts-expect-error Current choices constrain writes.
    await client.crm.me.customFields.update({ ...base, data: { topics: ['unknown-topic'] } });
    // @ts-expect-error The display name is not editable from an app.
    await client.crm.me.update({ displayName: 'Ada' });
}
void typeContractOnly;
