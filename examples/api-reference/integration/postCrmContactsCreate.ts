import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

export default async function createContact(suite: IntegrationClient) {
    return suite.api.crm.contacts.create({
        body: {
            firstName: 'Ada',
            lastName: 'Lovelace',
            emails: [{ email: 'ada@example.com', type: 'work' }]
        }
    });
}
