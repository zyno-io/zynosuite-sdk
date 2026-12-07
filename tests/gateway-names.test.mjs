import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sdkOperationNames, sdkOperationNamesDigestInput } from '../scripts/gateway-names.mjs';

const contacts = (operationId, extension = {}) => ({ operationId, tags: ['suiteCrm.contacts'], ...extension });
const spec = paths => ({ paths, 'x-tagGroups': [{ name: 'Suite', tags: ['suiteCrm.contacts'] }] });
const names = routes => Object.fromEntries(routes.map(({ id, segments }) => [id, segments.join('.')]));

test('derives resource paths from OpenAPI tags and operation IDs', () => {
    const routes = sdkOperationNames(
        spec({
            '/crm/contacts': { get: contacts('getCrmContactsIndex') },
            '/crm/contacts/{id}': { delete: contacts('deleteCrmContactsDelete'), get: contacts('getCrmContactsShow') },
            '/crm/contacts/{id}/archive': { post: contacts('postCrmContactsArchive') }
        })
    );
    assert.deepEqual(names(routes), {
        getCrmContactsIndex: 'crm.contacts.list',
        deleteCrmContactsDelete: 'crm.contacts.delete',
        getCrmContactsShow: 'crm.contacts.get',
        postCrmContactsArchive: 'crm.contacts.archive'
    });
});

test('uses explicit overrides and keeps colliding inferred operations reachable', () => {
    const paths = {
        '/crm/contacts': { get: contacts('getCrmContactsIndex'), parameters: [] },
        '/crm/contacts/all': { get: contacts('getCrmContactsList') },
        '/crm/contacts/{id}': { delete: contacts('deleteCrmContactsDelete', { 'x-zyno-sdk-path': 'crm.contacts.remove' }) }
    };
    const routes = sdkOperationNames(spec(paths));
    assert.deepEqual(names(routes), {
        getCrmContactsIndex: 'crm.contacts.getCrmContactsIndex',
        getCrmContactsList: 'crm.contacts.getCrmContactsList',
        deleteCrmContactsDelete: 'crm.contacts.remove'
    });
    const reordered = Object.fromEntries(Object.entries(paths).reverse());
    const reversedRoutes = sdkOperationNames(spec(reordered));
    assert.equal(sdkOperationNamesDigestInput(routes), sdkOperationNamesDigestInput(reversedRoutes));
    assert.throws(() => sdkOperationNames(spec({ '/': { get: contacts('getA', { 'x-zyno-sdk-path': 'crm.then' }) } })), /Invalid x-zyno-sdk-path/);
    assert.throws(
        () =>
            sdkOperationNames(
                spec({
                    '/': { get: contacts('getA', { 'x-zyno-sdk-path': 'crm.contacts' }) },
                    '/contacts': { get: contacts('getCrmContactsShow') }
                })
            ),
        /Conflicting x-zyno-sdk-path/
    );
});

test('strips the full module and controller prefix and retains every word in the action', () => {
    const tag = 'suiteCustomerApp.paymentMethods';
    const operation = operationId => ({ operationId, tags: [tag] });
    const routes = sdkOperationNames({
        'x-tagGroups': [
            { name: 'Suite', tags: [tag] },
            { name: 'Talk', tags: ['talkCdr'] }
        ],
        paths: {
            '/payment-methods': { get: operation('getCustomerAppPaymentMethodsIndex') },
            '/payment-methods/pending': { get: operation('getCustomerAppPaymentMethodsPendingList') },
            '/payment-methods/archived': { delete: operation('deleteCustomerAppPaymentMethodsArchivedDelete') },
            '/payment-methods/legacy': { get: operation('getSdkPaymentMethodsList') },
            '/payment-methods/unsupported': { get: operation('getCustomerAppPaymentMethodsettingsList') },
            '/talk/cdr/live': { get: { operationId: 'getCdrLiveList', tags: ['talkCdr'] } }
        }
    });
    assert.deepEqual(names(routes), {
        getCustomerAppPaymentMethodsIndex: 'customerApp.paymentMethods.list',
        getCustomerAppPaymentMethodsPendingList: 'customerApp.paymentMethods.pendingList',
        deleteCustomerAppPaymentMethodsArchivedDelete: 'customerApp.paymentMethods.archivedDelete',
        getSdkPaymentMethodsList: 'customerApp.paymentMethods.getSdkPaymentMethodsList',
        getCustomerAppPaymentMethodsettingsList: 'customerApp.paymentMethods.getCustomerAppPaymentMethodsettingsList',
        getCdrLiveList: 'talk.cdr.liveList'
    });
});
