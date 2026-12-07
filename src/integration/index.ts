import { operations } from '../generated/gateway/operations.js';
import type { IntegrationApi } from '../generated/gateway/operations.js';
import { createContactFiles } from './files.js';
import type { ContactFiles } from './files.js';
import { IntegrationTransport } from './transport.js';
import type { IntegrationClientOptions, OperationId, OperationInput } from './transport.js';

export { ZynoSuiteError } from '../errors.js';
export type {
    IntegrationClientOptions,
    IntegrationCredentials,
    IntegrationRequestOptions,
    OperationId,
    OperationInput,
    OperationResponse
} from './transport.js';
export type { ContactFiles } from './files.js';

export type { IntegrationApi } from '../generated/gateway/operations.js';

/** A Tenant Integration SDK client for server-side code. */
export interface IntegrationClient {
    readonly api: IntegrationApi;
    /** Transfer contact attachments through signed storage URLs. */
    readonly contactFiles: ContactFiles;
}

/** Creates a server-side client. Keep private credentials out of browser and customer app code. */
export function createIntegrationClient(options: IntegrationClientOptions = {}): IntegrationClient {
    const transport = new IntegrationTransport(options);
    const api: Namespace = Object.create(null);
    for (const id of Object.keys(operations) as OperationId[]) {
        const { sdkNamespace, sdkName } = operations[id];
        let namespace = api;
        for (const segment of sdkNamespace) {
            if (!Object.hasOwn(namespace, segment)) namespace[segment] = Object.create(null) as Namespace;
            namespace = namespace[segment] as Namespace;
        }
        namespace[sdkName] = (input: OperationInput<OperationId> = {}) => transport.operation(id, input);
    }
    return { api: api as unknown as IntegrationApi, contactFiles: createContactFiles(transport) };
}

interface Namespace {
    [name: string]: Namespace | ((input?: OperationInput<OperationId>) => Promise<unknown>);
}
