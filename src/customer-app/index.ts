import type { ModelShape, GeneratedSchema, GeneratedContactSchema } from '../models.js';
import type { SessionStore } from '../storage.js';
import type { RequestOptions, TransportOptions } from '../transport.js';
import type { Operations } from '../generated/operations.js';

import { Auth, withAuthentication } from '../auth.js';
import { ZynoSuiteError } from '../errors.js';
import { BrowserSessionStore } from '../storage.js';
import { Transport } from '../transport.js';
import { CustomerAppCrm } from './crm.js';
import { createCmsClient } from './cms.js';
import type { CustomerAppCms } from './cms.js';

export { Auth } from '../auth.js';
export type { AuthState } from '../auth.js';
export { ZynoSuiteError } from '../errors.js';
export { ContentClient, OwnedClient } from '../content.js';
export type { ContentQuery, OwnedQuery, ContentPage, OwnedEntry, OwnedPage, CreateMetadata, ReplaceMetadata } from '../content.js';
export { MediaClient } from '../media.js';
export type { PublicRendition, MemberRendition } from '../media.js';
export type {
    GeneratedSchema,
    GeneratedContactSchema,
    ModelShape,
    AppModels,
    ModelBinding,
    Entry,
    ReadModel,
    WriteModel,
    FieldSchema,
    TypeSchema,
    ModelView,
    JsonValue,
    MediaReference,
    RelationRead
} from '../models.js';
export { MemorySessionStore, BrowserSessionStore } from '../storage.js';
export type { SessionStore, SessionTransaction, StoredSession } from '../storage.js';
export type { RequestOptions, TransportOptions, Runtime } from '../transport.js';
export type * from '../generated/types.js';

export { CustomerAppCrm } from './crm.js';
export type { CrmCustomFields, CrmCustomFieldsUpdate } from './crm.js';
export type { CustomerAppCms } from './cms.js';

/**
 * Options for a Customer App SDK client without the CMS module: login and the customer's own CRM profile.
 *
 * `appKey` and `publishableKey` identify the app. Alpha releases default to `'alpha'` and stable releases default to `'production'`.
 * Native and server clients must also pass the app's registered HTTPS `origin`.
 */
export interface CustomerAppOptions extends TransportOptions {
    /**
     * Where a login is saved. Browsers use `BrowserSessionStore` when this is omitted.
     * Native apps must pass their own secure store. A server client must not pass one:
     * doing so throws `AUTHENTICATED_SSR_UNSUPPORTED`.
     */
    store?: SessionStore;
}
/** Options for a Customer App SDK client that also uses the CMS module. */
export interface CustomerAppCmsOptions<M extends ModelShape<M>> extends CustomerAppOptions {
    /** Turns on `client.cms`. `schema` is the export of the file written by `zynosuite-models`. */
    cms: { schema: GeneratedSchema<M> };
}
/**
 * The Customer App SDK client. Everything here works without a CMS schema.
 *
 * `R` and `W` are the read and write types of contact custom fields. They are inferred from `crm: { schema }`
 * and default to `Record<string, unknown>`, with values keyed by field ID, when no contact schema is passed.
 */
export interface CustomerAppClient<R extends object = Record<string, unknown>, W extends object = Record<string, unknown>> {
    /**
     * The signed-in customer's own CRM contact record, under `crm.me`: profile, addresses, emails, phones,
     * marketing preferences and approved custom fields. Always present. It needs a saved login, and an administrator
     * must switch CRM access on for the app; until then calls throw `CRM_ACCESS_DENIED` and the login is kept.
     */
    readonly crm: CustomerAppCrm<R, W>;
    /**
     * The key under which this client's login is saved. It is derived from the API address, environment,
     * app key, publishable key and origin. It does not identify the user, so it is not a per-user cache key.
     */
    readonly namespace: string;
    /** Sign-in, sign-out and the current login state. CRM decides who may sign in. */
    readonly auth: Auth;
    /**
     * The signed-in user's app membership and CRM contact summary: `appUserId`, `crmContactId` and
     * `contact` (`id`, plus `displayName`, `firstName`, `lastName` and `company`, each `string | null`).
     * Needs a saved login; throws `AUTHENTICATION_REQUIRED` without one. It needs no CRM access policy and
     * cannot be edited. The customer's full, editable profile is `crm.me`.
     */
    me(request?: RequestOptions): Promise<Operations['getSdkMe']['response']>;
    /** Stops listening for login changes and drops in-memory sign-in steps. It does not log the user out. */
    dispose(): void;
}
/** A Customer App SDK client created with `cms: { schema }`. */
export interface CustomerAppClientWithCms<
    M extends ModelShape<M>,
    R extends object = Record<string, unknown>,
    W extends object = Record<string, unknown>
> extends CustomerAppClient<R, W> {
    /** CMS content, per-user records and media, typed from the generated schema. */
    readonly cms: CustomerAppCms<M>;
}

/**
 * Creates a Customer App SDK client for a customer-facing website or native app.
 *
 * Pass `cms: { schema }` to add `client.cms`. Without it the client has `auth`, `me()`, `crm` and `dispose()`,
 * and no `cms` property, in its type and at runtime.
 *
 * `client.crm` is always present. Pass `crm: { schema: contactSchema }`, using the `contactSchema` export of the
 * file written by `zynosuite-models`, to read and write contact custom fields by name with generated types.
 * It is independent of `cms`. Without it, custom field values are keyed by field ID and untyped.
 *
 * Throws a `ZynoSuiteError` straight away for an unusable configuration, for example
 * `INVALID_ORIGIN` for a page not served over HTTPS, `ORIGIN_REQUIRED` for a native or server client without `origin`,
 * or `INVALID_SCHEMA_MANIFEST` for an unusable `cms.schema` or `crm.schema`.
 */
export function createCustomerAppClient<
    M extends ModelShape<M>,
    R extends object = Record<string, unknown>,
    W extends object = Record<string, unknown>
>(options: CustomerAppCmsOptions<M> & { crm?: { schema: GeneratedContactSchema<R, W> } }): CustomerAppClientWithCms<M, R, W>;
export function createCustomerAppClient<R extends object = Record<string, unknown>, W extends object = Record<string, unknown>>(
    options: CustomerAppOptions & { cms?: never; crm?: { schema: GeneratedContactSchema<R, W> } }
): CustomerAppClient<R, W>;
export function createCustomerAppClient<
    M extends ModelShape<M>,
    R extends object = Record<string, unknown>,
    W extends object = Record<string, unknown>
>(
    options: CustomerAppOptions & { cms?: { schema: GeneratedSchema<M> }; crm?: { schema: GeneratedContactSchema<R, W> } }
): CustomerAppClient<R, W> | CustomerAppClientWithCms<M, R, W> {
    const transport = new Transport(options);
    if (transport.runtime === 'server' && options.store) throw new ZynoSuiteError('AUTHENTICATED_SSR_UNSUPPORTED');
    let store = options.store;
    if (!store && transport.runtime === 'browser') {
        try {
            store = new BrowserSessionStore();
        } catch {
            /* Public reads still work when durable storage is unavailable. */
        }
    }
    const auth = new Auth(transport, store);
    const client: CustomerAppClient<R, W> = {
        crm: new CustomerAppCrm<R, W>(transport, auth, options.crm?.schema),
        namespace: transport.namespace,
        auth,
        me: (request: RequestOptions = {}) => withAuthentication(auth, secret => transport.operation('getSdkMe', { secret, ...request })),
        dispose: () => auth.dispose()
    };
    if (!options.cms) return client;
    return { ...client, cms: createCmsClient(transport, auth, options.cms.schema) };
}
