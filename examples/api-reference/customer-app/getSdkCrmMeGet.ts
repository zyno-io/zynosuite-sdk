import type { CustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';

// Use the App SDK client after the customer signs in.
export default async function getMyProfile(client: CustomerAppClient) {
    return client.crm.me.get();
}
