import type { Operations } from '../generated/operations.js';
import type { GeneratedContactSchema } from '../models.js';
import type { RequestOptions, Transport } from '../transport.js';
import { Auth, withAuthentication } from '../auth.js';
import { ZynoSuiteError } from '../errors.js';
import { ModelMapper } from '../models.js';

/**
 * The signed-in customer's contact custom field values, as returned by `crm.me.customFields`.
 *
 * `data` holds only the fields approved for the app. It is keyed by field name and typed when the client was
 * created with `crm: { schema }`; otherwise it is keyed by field ID and the values are untyped.
 * `revision` is the number to send back as `expectedRevision` (0 before the first save). `activeDefinitionId` is
 * the version of the contact field list the app is approved for. `definitionId` is the version the values were
 * last saved with, or `null` if none were saved. This is not a CMS entry: there is no `meta` object and no `raw` copy.
 */
export type CrmCustomFields<R extends object> = Omit<Operations['getSdkCrmMeCustomFields']['response'], 'data'> & { data: R };
/** The input to `crm.me.customFields.update`. */
export interface CrmCustomFieldsUpdate<W extends object> {
    /**
     * The version of the contact field list the values were built against. With a contact schema, pass
     * `contactSchema.type.definitionId`. Without one, pass `activeDefinitionId` from the last `get()`.
     */
    definitionId: string;
    /** The `revision` from the last read. Required for every save, however few fields it sends; the save is refused if the values changed in the meantime. */
    expectedRevision: number;
    /**
     * The writable fields to change: a partial set. A field left out keeps its value. `null` clears an optional
     * field and fails validation for a required one. With a contact schema this is keyed by field name and may hold
     * only writable fields. Without one it is keyed by field ID.
     */
    data: W;
}
type ContactModels<R extends object, W extends object> = {
    public: Record<never, never>;
    member: Record<never, never>;
    owned: { contact: { read: R; write: W } };
};

/**
 * Self-service access to the signed-in customer's own CRM contact record. Every Customer App SDK client has one
 * as `client.crm`, with or without the CMS module.
 *
 * Every method needs a saved login (`AUTHENTICATION_REQUIRED` without one) and acts only on the contact in that
 * login. Access is off until an administrator saves a CRM access policy on the app, and each area is switched on
 * separately. A call to an area that is off throws `CRM_ACCESS_DENIED` and leaves the customer signed in. Policy
 * changes apply to the next request. Notes, files, tags, staff-only fields and other contacts cannot be reached.
 *
 * `R` and `W` are the read and write types of the contact custom fields. They come from `crm: { schema }` and
 * default to `Record<string, unknown>`, keyed by field ID, when no contact schema is passed.
 */
export class CustomerAppCrm<R extends object = Record<string, unknown>, W extends object = Record<string, unknown>> {
    /** The signed-in customer's own contact: profile, addresses, emails, phones, preferences and custom fields. */
    readonly me;
    /**
     * Called by `createCustomerAppClient`; apps do not call this themselves. Throws `INVALID_SCHEMA_MANIFEST` when
     * `schema` is not a usable generated contact schema.
     */
    constructor(transport: Transport, auth: Auth, schema?: GeneratedContactSchema<R, W>) {
        const call = <K extends keyof Operations>(
            name: K,
            options: { body?: Operations[K]['body']; path?: Operations[K]['path']; signal?: AbortSignal } = {}
        ) => withAuthentication(auth, secret => transport.operation(name, { ...options, secret }));
        let reader: ModelMapper<ContactModels<R, W>> | undefined;
        let writer: ModelMapper<ContactModels<R, W>> | undefined;
        if (schema) {
            if (
                schema.formatVersion !== 1 ||
                !schema.appId ||
                schema.type?.key !== 'contact' ||
                !Array.isArray(schema.writeFieldIds) ||
                new Set(schema.writeFieldIds).size !== schema.writeFieldIds.length ||
                schema.writeFieldIds.some(id => !schema.type.fields.some(field => field.id === id)) ||
                schema.type.fields.some(field => !['text', 'number', 'boolean', 'enum', 'multiSelect', 'date', 'datetime'].includes(field.type))
            )
                throw new ZynoSuiteError('INVALID_SCHEMA_MANIFEST');
            const makeSchema = (write: boolean) => ({
                formatVersion: 1 as const,
                appId: schema.appId,
                schemaDigest: schema.type.schemaDigest,
                views: {
                    public: {},
                    member: {},
                    owned: {
                        contact: {
                            ...schema.type,
                            fields: write ? schema.type.fields.filter(field => schema.writeFieldIds.includes(field.id)) : schema.type.fields
                        }
                    }
                }
            });
            reader = new ModelMapper<ContactModels<R, W>>(makeSchema(false));
            writer = new ModelMapper<ContactModels<R, W>>(makeSchema(true));
        }
        const project = (result: Operations['getSdkCrmMeCustomFields']['response']): CrmCustomFields<R> => {
            if (
                !result ||
                typeof result !== 'object' ||
                !Number.isSafeInteger(result.revision) ||
                result.revision < 0 ||
                !result.data ||
                typeof result.data !== 'object' ||
                Array.isArray(result.data)
            )
                throw new ZynoSuiteError('INVALID_RESPONSE');
            if (!schema || !reader) return result as CrmCustomFields<R>;
            if (result.activeDefinitionId !== schema.type.definitionId) throw new ZynoSuiteError('SCHEMA_CHANGED', 409);
            const entry = reader.read('owned', 'contact', {
                meta: {
                    id: 'contact',
                    definitionId: result.definitionId ?? schema.type.definitionId,
                    activeDefinitionId: result.activeDefinitionId,
                    schemaDigest: schema.type.schemaDigest,
                    contextVersion: schema.type.definitionId,
                    writeRevision: result.revision
                },
                data: result.data
            });
            return { ...result, data: entry.data };
        };
        this.me = {
            /**
             * Reads the profile: `id`, `displayName`, `firstName`, `lastName`, `company` and `birthdate` (`YYYY-MM-DD`).
             * Every value except `id` is `null` when not set. Throws `CONTACT_NOT_FOUND` when the contact is no longer active.
             */
            get: (options: RequestOptions = {}) => call('getSdkCrmMeGet', { signal: options.signal }),
            /**
             * Changes profile fields and returns the updated profile. Send only the fields to change; `null` clears one.
             * Only `firstName`, `lastName`, `company` and `birthdate` can be sent, and only the ones the administrator made
             * editable. Any other field throws `CRM_ACCESS_DENIED` and nothing is changed. `displayName` is not editable.
             */
            update: (body: Operations['putSdkCrmMeUpdate']['body'], options: RequestOptions = {}) =>
                call('putSdkCrmMeUpdate', { body, signal: options.signal }),
            /** The customer's marketing consent. */
            preferences: {
                /**
                 * Reads `marketingOptOut`: `true` means opted out, `false` means asked and not opted out, and `null` means
                 * never asked. Treat `null` as no answer yet, not as consent.
                 */
                get: (options: RequestOptions = {}) => call('getSdkCrmMePreferences', { signal: options.signal }),
                /** Saves `marketingOptOut` (`true`, `false` or `null`) and returns the saved value. No other property is accepted. */
                update: (body: Operations['putSdkCrmMeUpdatePreferences']['body'], options: RequestOptions = {}) =>
                    call('putSdkCrmMeUpdatePreferences', { body, signal: options.signal })
            },
            /** The contact custom fields an administrator approved for this app. */
            customFields: {
                /**
                 * Reads the approved custom field values. With a contact schema, fields are returned by name, a field with
                 * no usable stored value reads as `null`, and choices read as plain strings.
                 *
                 * Throws `CRM_SCHEMA_APPROVAL_REQUIRED` when staff changed the contact field list and the app has not been
                 * approved again, and `SCHEMA_CHANGED` when the approved field list is newer than the client's contact schema.
                 */
                get: async (options: RequestOptions = {}): Promise<CrmCustomFields<R>> => {
                    const result = await call('getSdkCrmMeCustomFields', { signal: options.signal });
                    return project(result);
                },
                /**
                 * Changes the writable fields present in `data`, and returns the new values and `revision`. A field left out
                 * of `data` keeps its value; `null` clears an optional field and fails validation for a required one. Fields the
                 * app cannot write, including ones it cannot see, keep their values. With a contact schema only the writable
                 * fields present in `data` are sent. A partial save gets the same revision and field list checks as a full one.
                 *
                 * Throws `MODEL_VALIDATION_FAILED` before sending when `data` does not fit the contact schema, and
                 * `SCHEMA_CHANGED` when `definitionId` is not the schema's. The server answers `WRITE_CONFLICT` when the values
                 * changed since the last read (call `get()` again), `SCHEMA_CHANGED` when `definitionId` is not the current field
                 * list, `CRM_SCHEMA_APPROVAL_REQUIRED` when the app must be approved again, and `VALIDATION_FAILED` when a value,
                 * a field the app may not write or the total size is refused. `VALIDATION_FAILED` can also come from a field the
                 * app cannot see; staff must correct that. Sent once; never retried automatically.
                 */
                update: async (input: CrmCustomFieldsUpdate<W>, options: RequestOptions = {}): Promise<CrmCustomFields<R>> => {
                    if (schema && input.definitionId !== schema.type.definitionId) throw new ZynoSuiteError('SCHEMA_CHANGED', 409);
                    if (!input.data || typeof input.data !== 'object' || Array.isArray(input.data))
                        throw new ZynoSuiteError('MODEL_VALIDATION_FAILED');
                    const body = {
                        ...input,
                        data: writer ? writer.write('contact', input.data, { partial: true }) : Object.fromEntries(Object.entries(input.data))
                    };
                    const result = await call('putSdkCrmMeUpdateCustomFields', { body, signal: options.signal });
                    return project(result);
                }
            },
            /**
             * The customer's postal addresses. An address in use by another record, such as an order, is not edited in
             * place: `update` returns a replacement with a new `id`. Always carry on with the `id` from the response.
             */
            addresses: {
                /** Lists current addresses as a plain array: at most 200, in a stable order, with no paging. */
                list: (options: RequestOptions = {}) => call('getSdkCrmMeAddresses', { signal: options.signal }),
                /**
                 * Adds an address. Every property is required; send `null` for a part that does not apply.
                 * It becomes the primary address if the contact has none.
                 */
                create: (body: Operations['postSdkCrmMeCreateAddress']['body'], options: RequestOptions = {}) =>
                    call('postSdkCrmMeCreateAddress', { body, signal: options.signal }),
                /** Replaces the whole address and resets `isVerified`. The returned `id` may differ from the one passed in. */
                update: (id: string, body: Operations['putSdkCrmMeUpdateAddress']['body'], options: RequestOptions = {}) =>
                    call('putSdkCrmMeUpdateAddress', { path: { id }, body, signal: options.signal }),
                /** Removes an address. If it was primary, the contact is left with no primary address. */
                remove: (id: string, options: RequestOptions = {}) => call('deleteSdkCrmMeRemoveAddress', { path: { id }, signal: options.signal }),
                /** Makes one of the customer's current addresses the primary address. */
                setPrimary: (id: string, options: RequestOptions = {}) => call('putSdkCrmMePrimaryAddress', { path: { id }, signal: options.signal })
            },
            /**
             * The customer's email addresses. The entry with `loginEmail: true` is the one they sign in with; `update`
             * and `remove` on it throw `LOGIN_EMAIL_REQUIRES_VERIFICATION`. Emails added or changed here are `unconfirmed`,
             * and there is no method yet to confirm them. An unconfirmed email is left out of identity matching and cannot
             * become primary. As with addresses, `update` can return a new `id`.
             */
            emails: {
                /** Lists current emails as a plain array: at most 200, in a stable order, with no paging. */
                list: (options: RequestOptions = {}) => call('getSdkCrmMeEmails', { signal: options.signal }),
                /**
                 * Adds an additional, unconfirmed email. It cannot be used to sign in.
                 * Throws `CONTACT_POINT_EXISTS` for an email the customer already has.
                 */
                create: (body: Operations['postSdkCrmMeCreateEmail']['body'], options: RequestOptions = {}) =>
                    call('postSdkCrmMeCreateEmail', { body, signal: options.signal }),
                /**
                 * Replaces an additional email. Changing the address marks it unconfirmed again.
                 * The returned `id` may differ from the one passed in.
                 */
                update: (id: string, body: Operations['putSdkCrmMeUpdateEmail']['body'], options: RequestOptions = {}) =>
                    call('putSdkCrmMeUpdateEmail', { path: { id }, body, signal: options.signal }),
                /** Removes an additional email. If it was primary, the contact is left with no primary email. */
                remove: (id: string, options: RequestOptions = {}) => call('deleteSdkCrmMeRemoveEmail', { path: { id }, signal: options.signal }),
                /**
                 * Makes a confirmed email the contact's primary email. Throws `CONTACT_POINT_UNCONFIRMED` (409) for an
                 * unconfirmed one. This does not change the email the customer signs in with.
                 */
                setPrimary: (id: string, options: RequestOptions = {}) => call('putSdkCrmMePrimaryEmail', { path: { id }, signal: options.signal })
            },
            /**
             * The customer's phone numbers, stored in E.164 form such as `+15125550123`. Phone IDs do not change on update.
             * A new phone, or one whose number changes, is `unconfirmed`: it is left out of identity matching and cannot
             * become primary. There is no method yet to confirm one.
             */
            phones: {
                /** Lists phone numbers as a plain array: at most 200, in a stable order, with no paging. */
                list: (options: RequestOptions = {}) => call('getSdkCrmMePhones', { signal: options.signal }),
                /**
                 * Adds an unconfirmed phone number. Common formats are accepted; read the stored form from the response.
                 */
                create: (body: Operations['postSdkCrmMeCreatePhone']['body'], options: RequestOptions = {}) =>
                    call('postSdkCrmMeCreatePhone', { body, signal: options.signal }),
                /** Replaces the whole entry. `extension` and `type` are cleared when left out. Changing the number marks it unconfirmed. */
                update: (id: string, body: Operations['putSdkCrmMeUpdatePhone']['body'], options: RequestOptions = {}) =>
                    call('putSdkCrmMeUpdatePhone', { path: { id }, body, signal: options.signal }),
                /** Removes a phone number. If it was primary, the contact is left with no primary phone. */
                remove: (id: string, options: RequestOptions = {}) => call('deleteSdkCrmMeRemovePhone', { path: { id }, signal: options.signal }),
                /** Makes a confirmed phone the primary phone. Throws `CONTACT_POINT_UNCONFIRMED` (409) for an unconfirmed one. */
                setPrimary: (id: string, options: RequestOptions = {}) => call('putSdkCrmMePrimaryPhone', { path: { id }, signal: options.signal })
            }
        };
    }
}
