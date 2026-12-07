import type { CustomerAppClientWithCms } from '@zyno-io/zynosuite-sdk/customer-app';

import type { AppModels } from '../../zyno.generated.js';

// Set up the client with your app's generated CMS schema.
// Use a type key and slug from your published content.
export default async function getArticle(client: CustomerAppClientWithCms<AppModels>) {
    return client.cms.content.getBySlug('article', 'getting-started');
}
