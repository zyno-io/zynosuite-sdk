import { createCustomerAppClient, type SessionStore } from '@zyno-io/zynosuite-sdk/customer-app';

import { schema } from './zyno.generated.js';

/** The host supplies an atomic secure-storage adapter implementing SessionStore. */
export function createNativeClient(store: SessionStore) {
    return createCustomerAppClient({
        environment: 'alpha',
        appKey: 'example-app',
        publishableKey: 'example-publishable-key',
        cms: { schema },
        runtime: 'native',
        origin: 'https://example.app',
        store
    });
}
