import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

export default async function getContact(suite: IntegrationClient, contactId: string) {
    return suite.api.crm.contacts.get({ path: { id: contactId } });
}
