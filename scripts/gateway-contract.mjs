import { sdkOperationNames } from './gateway-names.mjs';

export function gatewayOperations(spec) {
    return sdkOperationNames(spec).map(({ path, method, segments }) => {
        const item = spec.paths[path];
        const operation = item[method];
        const parameters = new Map();
        for (const parameter of [...(item.parameters ?? []), ...(operation.parameters ?? [])].map(value => resolveComponent(spec, value))) {
            parameters.set(parameter.in + ':' + parameter.name, parameter);
        }
        const responses = Object.fromEntries(
            Object.entries(operation.responses ?? {}).map(([status, value]) => [status, resolveComponent(spec, value)])
        );
        return {
            path,
            method,
            segments,
            operation: {
                ...operation,
                parameters: [...parameters.values()],
                requestBody: resolveComponent(spec, operation.requestBody),
                responses,
                security: operation.security ?? spec.security ?? []
            }
        };
    });
}

function resolveComponent(spec, value) {
    const ref = value?.$ref;
    if (!ref) return value;
    if (!ref.startsWith('#/components/')) throw new Error(`Unsupported OpenAPI reference: ${ref}`);
    const resolved = ref
        .slice(2)
        .split('/')
        .reduce((item, key) => item?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], spec);
    if (!resolved || resolved.$ref) throw new Error(`Unresolved OpenAPI reference: ${ref}`);
    return resolved;
}

export function gatewaySecurity(spec, requirements) {
    const alternatives = requirements.map(requirement => Object.keys(requirement).sort());
    const supported = alternatives.flatMap(names => {
        if (!names.length) return [];
        const schemes = names.map(name => spec.components?.securitySchemes?.[name]);
        if (schemes.length === 1 && schemes[0]?.type === 'http' && schemes[0].scheme === 'basic') return [{ type: 'api-key' }];
        const bearer = schemes.find(scheme => scheme?.type === 'http' && scheme.scheme === 'bearer');
        const tenant = schemes.find(scheme => scheme?.type === 'apiKey' && scheme.in === 'header' && scheme.name.toLowerCase() === 'x-zs-tid');
        if (bearer && schemes.length === (tenant ? 2 : 1)) return [{ type: 'access-token', tenantHeader: tenant?.name }];
        return [];
    });
    return { anonymous: !alternatives.length || alternatives.some(names => names.length === 0), credentials: supported };
}
