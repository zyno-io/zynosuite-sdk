import type { Auth } from '../auth.js';
import type { GeneratedSchema, ModelShape } from '../models.js';
import type { Transport } from '../transport.js';

import { ContentClient, OwnedClient } from '../content.js';
import { MediaClient } from '../media.js';
import { ModelMapper } from '../models.js';

/** The CMS module of a Customer App SDK client. Present only when the client was created with `cms: { schema }`. */
export interface CustomerAppCms<M extends ModelShape<M>> {
    /** Published content approved as public. Needs no login and never sends the saved login. */
    readonly content: ContentClient<M, 'public'>;
    /** Published content approved for signed-in members. Never falls back to public content. */
    readonly memberContent: ContentClient<M, 'member'>;
    /** The signed-in user's own records: read, create, replace, delete and sync. */
    readonly owned: OwnedClient<M>;
    /** Image uploads for signed-in users, and short-lived display URLs for media fields. */
    readonly media: MediaClient<M>;
}

// Builds the CMS module on the app client's transport and login. Apps use createCustomerAppClient instead.
export function createCmsClient<M extends ModelShape<M>>(transport: Transport, auth: Auth, schema: GeneratedSchema<M>): CustomerAppCms<M> {
    const mapper = new ModelMapper(schema);
    return {
        content: new ContentClient('public', transport, auth, mapper),
        memberContent: new ContentClient('member', transport, auth, mapper),
        owned: new OwnedClient(transport, auth, mapper),
        media: new MediaClient<M>(transport, auth)
    };
}
