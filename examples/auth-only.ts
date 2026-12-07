import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';
import * as shared from '@zyno-io/zynosuite-sdk';

const client = createCustomerAppClient({ appKey: 'example-app', publishableKey: 'example-key', runtime: 'browser' });
void client.auth.restore();
// @ts-expect-error CMS is absent when no CMS schema is configured.
void client.cms;
type AssertFalse<T extends false> = T;
export type RootHasNoFactory = AssertFalse<'createClient' extends keyof typeof shared ? true : false>;
