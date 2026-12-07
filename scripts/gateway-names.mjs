// Shared by the SDK generator and the ZynoSuite API reference.
const verbs = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
const identifier = /^[A-Za-z_$][\w$]*$/;
const reserved = new Set(['__proto__', 'prototype', 'constructor', 'then']);
const standardActions = {
    get: { Get: 'get', Show: 'get', Index: 'list', List: 'list' },
    post: { Create: 'create' },
    put: { Update: 'update', Replace: 'replace' },
    patch: { Update: 'update' },
    delete: { Delete: 'delete', Remove: 'delete' }
};

const lowerFirst = word => word.charAt(0).toLowerCase() + word.slice(1);
const upperFirst = word => word.charAt(0).toUpperCase() + word.slice(1);
const validSegment = name => identifier.test(name) && !reserved.has(name);
const safeNamespace = segment => {
    const name = lowerFirst(segment.replace(/[^a-zA-Z0-9_$]/g, '_'));
    return validSegment(name) ? name : '_' + name;
};

function tagNaming(tag, service = 'other') {
    if (!tag) return { namespace: [service], controllerPrefixes: [] };
    if (service === 'suite' && /^suite[A-Z]/.test(tag)) {
        const suiteTag = tag.slice('suite'.length);
        let [module, ...controllers] = suiteTag.split('.');
        if (!controllers.length) {
            // Legacy Suite tags concatenate the single-word module and controller.
            const [, legacyModule, controller] = /^([A-Z][a-z0-9]*)(.*)$/.exec(suiteTag);
            module = legacyModule;
            controllers = controller ? [controller] : [];
        }
        const moduleName = module === 'Form' ? 'forms' : lowerFirst(module);
        return {
            namespace: [moduleName, ...controllers],
            controllerPrefixes: [[module, ...controllers].map(upperFirst).join('')]
        };
    }

    let resource = tag;
    while (service && resource.toLowerCase().startsWith(service) && /^[A-Z.]/.test(resource.slice(service.length))) {
        resource = resource.slice(service.length).replace(/^\./, '');
    }
    const controllers = resource.toLowerCase() === service ? [] : resource.split('.').filter(Boolean);
    const controller = controllers.map(upperFirst).join('');
    return {
        namespace: [service, ...controllers],
        controllerPrefixes: controller ? [upperFirst(service) + controller, controller] : [upperFirst(service)]
    };
}

function methodName(operationId, method, controllerPrefixes) {
    for (const controllerPrefix of controllerPrefixes) {
        const prefix = method + controllerPrefix;
        if (!operationId.startsWith(prefix)) continue;
        const action = operationId.slice(prefix.length);
        if (!/^[A-Z]/.test(action)) continue;
        const aliases = standardActions[method] ?? {};
        return Object.hasOwn(aliases, action) ? aliases[action] : lowerFirst(action);
    }
    return operationId;
}

/** Derives one unique callable property path for each published operation. */
export function sdkOperationNames(spec) {
    const services = new Map((spec['x-tagGroups'] ?? []).flatMap(group => group.tags.map(tag => [tag, group.name.toLowerCase()])));
    const ids = new Set();
    const routes = [];
    for (const [path, item] of Object.entries(spec.paths)) {
        for (const [method, operation] of Object.entries(item)) {
            if (!verbs.has(method)) continue;
            const id = operation.operationId;
            if (typeof id !== 'string' || !id || ids.has(id)) throw new Error(`Missing or duplicate operation ID for ${method} ${path}: ${id}`);
            ids.add(id);
            const tag = operation.tags?.[0];
            const { namespace, controllerPrefixes } = tagNaming(tag, services.get(tag));
            const override = operation['x-zyno-sdk-path'];
            const segments =
                override === undefined
                    ? [...namespace.map(safeNamespace), methodName(id, method, controllerPrefixes)]
                    : typeof override === 'string'
                      ? override.split('.')
                      : [];
            if (
                segments.length < 2 ||
                (override !== undefined && !segments.every(segment => validSegment(segment) && lowerFirst(segment) === segment))
            ) {
                throw new Error(`Invalid x-zyno-sdk-path for ${id}`);
            }
            routes.push({ id, method, path, segments, explicit: override !== undefined });
        }
    }

    // Reserve explicit names and namespaces first. An ambiguous inferred method keeps its operation ID.
    const namespaces = new Set();
    const candidates = new Map();
    for (const route of routes) {
        const { segments } = route;
        for (let length = 1; length < segments.length; length++) namespaces.add(JSON.stringify(segments.slice(0, length)));
        const key = JSON.stringify(segments);
        const group = candidates.get(key) ?? [];
        group.push(route);
        candidates.set(key, group);
    }
    const used = new Set(namespaces);
    const fallbacks = [];
    for (const [key, group] of candidates) {
        const overrides = group.filter(route => route.explicit);
        if (overrides.length > 1 || (overrides.length && namespaces.has(key))) {
            throw new Error(`Conflicting x-zyno-sdk-path ${group[0].segments.join('.')}`);
        }
        const inferred = group[0];
        const preferred =
            overrides[0] ?? (group.length === 1 && inferred.segments.every(validSegment) && !namespaces.has(key) ? inferred : undefined);
        if (preferred) used.add(key);
        fallbacks.push(...group.filter(route => route !== preferred));
    }
    for (const route of fallbacks.sort((left, right) => (left.id < right.id ? -1 : 1))) {
        const namespace = route.segments.slice(0, -1);
        const encoded = route.id.replace(/[^a-zA-Z0-9_$]/g, '_');
        const stem = validSegment(encoded) ? encoded : '_' + encoded;
        let segments = [...namespace, stem];
        for (let suffix = 2; used.has(JSON.stringify(segments)); suffix++) {
            segments = [...namespace, stem + '_' + suffix];
        }
        used.add(JSON.stringify(segments));
        route.segments = segments;
    }
    return routes.map(({ id, method, path, segments }) => ({ id, method, path, segments }));
}

/** Stable input for comparing the published SDK's operation names with a live OpenAPI document. */
export function sdkOperationNamesDigestInput(routes) {
    return JSON.stringify(
        [...routes]
            .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
            .map(({ id, method, path, segments }) => [id, method, path, segments])
    );
}
