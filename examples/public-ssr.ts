import { createCustomerAppClient } from '@zyno-io/zynosuite-sdk/customer-app';

import { schema } from './zyno.generated.js';

/** Create per request; SSR v1 is anonymous text content only. */
export async function renderArticleTitle(slug: string): Promise<string> {
    const client = createCustomerAppClient({
        environment: 'alpha',
        appKey: 'example-app',
        publishableKey: 'example-publishable-key',
        cms: { schema },
        runtime: 'server',
        origin: 'https://example.app'
    });
    const article = await client.cms.content.getBySlug('article', slug);
    return article.data.title ?? 'Untitled';
}
