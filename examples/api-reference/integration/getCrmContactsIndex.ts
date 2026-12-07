import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

// Create the Integration SDK client on your server.
export default async function listActiveContacts(suite: IntegrationClient) {
    return suite.api.crm.contacts.list({ query: { status: 'active' } });
}
