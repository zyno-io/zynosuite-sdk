import type { IntegrationClient } from '@zyno-io/zynosuite-sdk/integration';

export default function listCmsTypes(suite: IntegrationClient) {
    return suite.api.cms.types.list();
}
