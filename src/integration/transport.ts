import type { Operations } from '../generated/gateway/operations.js';
import { operations } from '../generated/gateway/operations.js';
import { ZynoSuiteError, protocolError } from '../errors.js';
import { defaultSuiteEnvironment, suiteApiBases } from '../environment.js';

/** Per-call options accepted by every generated operation. */
export interface IntegrationRequestOptions {
    /** Abort this signal to cancel the call. The call then fails with `ABORTED`. */
    signal?: AbortSignal;
}
/**
 * The private credential a client uses. Pick one:
 *
 * - `api-key`: the business's private API key. Server-side use only.
 * - `access-token`: a ZynoAuth access token. Supply `tenantId` for an account token.
 *   Scoped CLI tokens already carry their tenant.
 *
 * The provider function is called before every request, including each retry, and the result is
 * never stored. Return the current value each time, so rotating a key or renewing a token needs no
 * new client. The SDK has no staff login and does not refresh tokens; your code supplies a valid one.
 * If the provider throws, the call fails with `CREDENTIAL_PROVIDER_FAILED` and the original error is
 * dropped so that a secret in its message cannot leak.
 */
export type IntegrationCredentials =
    | { type: 'api-key'; getKey: () => string | Promise<string> }
    | { type: 'access-token'; getToken: () => string | Promise<string>; tenantId?: string };
/** Options for `createIntegrationClient`. */
export interface IntegrationClientOptions {
    /** The private credential to use for authenticated operations. */
    auth?: IntegrationCredentials;
    /** Which ZynoSuite environment to call. Alpha releases default to `'alpha'` and stable releases default to `'production'`. */
    environment?: 'production' | 'alpha';
    /** A different API address. Use HTTPS. Local tests can use HTTP on a loopback address. */
    apiBase?: string;
    /** Your own `fetch` function, for tests or a proxy. Defaults to the global `fetch`. */
    fetch?: typeof globalThis.fetch;
    /**
     * How long one attempt may take, in milliseconds. Defaults to 30 seconds; at most one hour.
     * For a streamed CSV export the limit runs until the body has been read to the end or cancelled.
     */
    timeoutMs?: number;
    /**
     * Extra attempts for a failed read (GET), from 0 to 5. Defaults to 2. Requests that change data
     * are never retried.
     */
    maxReadRetries?: number;
    /**
     * The longest pause the SDK takes before a retry, in milliseconds. Defaults to 10 seconds; at
     * most 60. If a retry would need a longer wait, for example because the server asked for one, the
     * error is thrown instead; `retryAfterSeconds` holds the server's wait when it gave one.
     */
    maxRetryDelayMs?: number;
}
export type OperationId = keyof Operations;
export type OperationInput<K extends OperationId> = Operations[K]['input'] & IntegrationRequestOptions;
export type OperationResponse<K extends OperationId> = Operations[K]['response'];

interface RequestInput extends IntegrationRequestOptions {
    path?: Record<string, unknown>;
    query?: Record<string, unknown>;
    headers?: Record<string, unknown>;
    body?: unknown;
    contentType?: string;
}

export interface OperationMetadata {
    sdkNamespace: readonly string[];
    sdkName: string;
    method: string;
    path: string;
    requestMedia: readonly string[];
    fileFields: readonly string[];
    responses: Readonly<Record<string, readonly string[]>>;
    headers: readonly string[];
    anonymous: boolean;
    credentials: readonly { type: IntegrationCredentials['type']; tenantHeader?: string }[];
}

export class IntegrationTransport {
    private readonly base: string;
    private readonly fetcher: typeof globalThis.fetch;
    private readonly timeout: number;
    private readonly retries: number;
    private readonly maxDelay: number;
    constructor(private readonly options: IntegrationClientOptions) {
        if (
            typeof window !== 'undefined' ||
            typeof document !== 'undefined' ||
            typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
        )
            throw new ZynoSuiteError('INTEGRATION_BROWSER_UNSUPPORTED');
        let base: URL;
        const environment = options.environment ?? defaultSuiteEnvironment;
        if (!Object.hasOwn(suiteApiBases, environment)) throw new ZynoSuiteError('INVALID_ENVIRONMENT');
        try {
            base = new URL(options.apiBase ?? suiteApiBases[environment]);
        } catch {
            throw new ZynoSuiteError('INVALID_API_BASE');
        }
        if (
            base.username ||
            base.password ||
            base.search ||
            base.hash ||
            (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))
        )
            throw new ZynoSuiteError('INVALID_API_BASE');
        if (options.auth && !['api-key', 'access-token'].includes(options.auth.type)) throw new ZynoSuiteError('INVALID_INTEGRATION_AUTH');
        this.base = base.href.replace(/\/$/, '');
        this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.timeout = options.timeoutMs ?? 30_000;
        this.retries = options.maxReadRetries ?? 2;
        this.maxDelay = options.maxRetryDelayMs ?? 10_000;
        if (
            !Number.isFinite(this.timeout) ||
            this.timeout <= 0 ||
            this.timeout > 3_600_000 ||
            !Number.isInteger(this.retries) ||
            this.retries < 0 ||
            this.retries > 5 ||
            !Number.isFinite(this.maxDelay) ||
            this.maxDelay < 0 ||
            this.maxDelay > 60_000
        )
            throw new ZynoSuiteError('INVALID_TRANSPORT_OPTIONS');
    }
    async operation<K extends OperationId>(name: K, input: OperationInput<K>): Promise<OperationResponse<K>>;
    async operation<K extends OperationId>(name: K, input: RequestInput): Promise<OperationResponse<K>> {
        const operation = operations[name];
        const auth = this.options.auth;
        const credential = operation.credentials.find(choice => choice.type === auth?.type);
        if (!operation.anonymous && !credential) throw new ZynoSuiteError('INTEGRATION_CREDENTIAL_REQUIRED');

        const path = operation.path.replace(/\{([^{}]+)\}/g, (_placeholder, key: string) => {
            const value = input.path?.[key];
            if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
                throw new ZynoSuiteError('INVALID_PATH_PARAMETER');
            const segment = String(value);
            if (
                !segment ||
                segment === '.' ||
                segment === '..' ||
                /[\\/]/.test(segment) ||
                [...segment].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
            )
                throw new ZynoSuiteError('INVALID_PATH_PARAMETER');
            return encodeURIComponent(segment);
        });
        const url = new URL(this.base + path);
        for (const [key, value] of Object.entries(input.query ?? {})) {
            if (value === undefined || value === null) continue;
            for (const part of Array.isArray(value) ? value : [value]) {
                if (!['string', 'number', 'boolean'].includes(typeof part)) throw new ZynoSuiteError('INVALID_QUERY');
                url.searchParams.append(key, String(part));
            }
        }
        const responseMedia = [...new Set(Object.values(operation.responses).flat())];
        const headers = new Headers({ accept: responseMedia.join(', ') || '*/*' });
        for (const [key, value] of Object.entries(input.headers ?? {})) {
            const lower = key.toLowerCase();
            if (!operation.headers.includes(lower) || ['authorization', 'cookie', 'host', 'x-zs-tid', 'content-type'].includes(lower))
                throw new ZynoSuiteError('INVALID_REQUEST_HEADER');
            if (value !== undefined && value !== null) headers.set(key, String(value));
        }
        if (credential?.tenantHeader && auth?.type === 'access-token' && auth.tenantId !== undefined) {
            if (!auth.tenantId || /[^\x21-\x7e]/.test(auth.tenantId)) throw new ZynoSuiteError('INVALID_INTEGRATION_AUTH');
            headers.set(credential.tenantHeader, auth.tenantId);
        }
        const body = requestBody(operation, input, headers);
        for (let attempt = 0; ; attempt++) {
            if (input.signal?.aborted) throw new ZynoSuiteError('ABORTED');
            const controller = new AbortController();
            const abort = () => controller.abort();
            input.signal?.addEventListener('abort', abort, { once: true });
            const timer = setTimeout(() => {
                controller.abort();
                cleanup();
            }, this.timeout);
            let transfer = false;
            const cleanup = () => {
                clearTimeout(timer);
                input.signal?.removeEventListener('abort', abort);
            };
            try {
                if (credential && auth) {
                    const value = await this.loadCredential(auth, controller.signal, input.signal);
                    if (controller.signal.aborted) throw new ZynoSuiteError(input.signal?.aborted ? 'ABORTED' : 'TIMEOUT');
                    if (typeof value !== 'string' || !value || value.length > 8192 || /[^\x21-\x7e]/.test(value))
                        throw new ZynoSuiteError('INVALID_INTEGRATION_AUTH');
                    headers.set('authorization', auth.type === 'api-key' ? `Basic ${btoa('api:' + value)}` : `Bearer ${value}`);
                }
                const response = await this.fetcher(url, {
                    method: operation.method,
                    headers,
                    body,
                    signal: controller.signal,
                    credentials: 'omit',
                    redirect: 'error'
                });
                if (!response.ok) {
                    const payload = await response.json().catch(() => null);
                    const error = protocolError(response.status, payload, response.headers.get('retry-after'));
                    if (operation.method === 'GET' && attempt < this.retries && [429, 502, 503, 504].includes(response.status)) {
                        const delay = error.retryAfterSeconds === undefined ? 100 * 2 ** attempt : error.retryAfterSeconds * 1000;
                        if (delay <= this.maxDelay) {
                            cleanup();
                            await pause(delay, input.signal);
                            continue;
                        }
                    }
                    throw error;
                }
                const media = operation.responses[response.status] ?? operation.responses['2XX'] ?? operation.responses.default;
                if (!media) {
                    if (Object.keys(operation.responses).length) throw new ZynoSuiteError('INVALID_RESPONSE');
                } else if (response.status === 204 || operation.method === 'HEAD' || !media.length) {
                    await response.body?.cancel();
                    return undefined as OperationResponse<K>;
                }
                const mediaType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
                if (media && (!mediaType || !media.some(type => matchesMediaType(type, mediaType)))) {
                    await response.body?.cancel();
                    throw new ZynoSuiteError('INVALID_RESPONSE');
                }
                if (media && mediaType && isJson(mediaType) && media.some(isJson)) {
                    const payload = await response.json().catch(() => {
                        throw new ZynoSuiteError(input.signal?.aborted ? 'ABORTED' : controller.signal.aborted ? 'TIMEOUT' : 'INVALID_RESPONSE');
                    });
                    return payload as OperationResponse<K>;
                }
                if (!response.body) {
                    cleanup();
                    return response as OperationResponse<K>;
                }
                transfer = true;
                return streamingResponse(response, cleanup, controller, input.signal) as OperationResponse<K>;
            } catch (error) {
                if (error instanceof ZynoSuiteError) throw error;
                if (input.signal?.aborted) throw new ZynoSuiteError('ABORTED');
                if (controller.signal.aborted) throw new ZynoSuiteError('TIMEOUT');
                if (operation.method !== 'GET' || attempt >= this.retries) throw new ZynoSuiteError('NETWORK_ERROR');
                cleanup();
                await pause(Math.min(100 * 2 ** attempt, this.maxDelay), input.signal);
            } finally {
                if (!transfer) cleanup();
            }
        }
    }
    private async loadCredential(auth: IntegrationCredentials, signal: AbortSignal, caller?: AbortSignal): Promise<string> {
        const aborted = () => new ZynoSuiteError(caller?.aborted ? 'ABORTED' : 'TIMEOUT');
        if (signal.aborted) throw aborted();
        let abort!: () => void;
        const cancelled = new Promise<never>((_resolve, reject) => {
            abort = () => reject(aborted());
            signal.addEventListener('abort', abort, { once: true });
        });
        try {
            const provider = new Promise<string>(resolve => resolve(auth.type === 'api-key' ? auth.getKey() : auth.getToken()));
            const value = await Promise.race([provider, cancelled]);
            return value;
        } catch {
            if (signal.aborted) throw aborted();
            throw new ZynoSuiteError('CREDENTIAL_PROVIDER_FAILED');
        } finally {
            signal.removeEventListener('abort', abort);
        }
    }
    async signedRequest(
        urlValue: string,
        method: 'GET' | 'PUT',
        body: Blob | undefined,
        signedHeaders: Record<string, string>,
        input: IntegrationRequestOptions
    ): Promise<Response> {
        let url: URL;
        try {
            url = new URL(urlValue);
        } catch {
            throw new ZynoSuiteError('INVALID_UPLOAD_URL');
        }
        if (
            url.username ||
            url.password ||
            url.hash ||
            (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
        )
            throw new ZynoSuiteError('INVALID_UPLOAD_URL');
        for (const name of Object.keys(signedHeaders))
            if (/^(?:authorization|cookie|x-zs-|x-api-key)/i.test(name)) throw new ZynoSuiteError('INVALID_UPLOAD_HEADERS');
        if (input.signal?.aborted) throw new ZynoSuiteError('ABORTED');
        const controller = new AbortController();
        const abort = () => controller.abort();
        input.signal?.addEventListener('abort', abort, { once: true });
        const cleanup = () => {
            clearTimeout(timer);
            input.signal?.removeEventListener('abort', abort);
        };
        const timer = setTimeout(() => {
            controller.abort();
            cleanup();
        }, 300_000);
        let transfer = false;
        try {
            const response = await this.fetcher(url, {
                method,
                body,
                headers: signedHeaders,
                signal: controller.signal,
                credentials: 'omit',
                redirect: 'error'
            });
            if (!response.ok) throw new ZynoSuiteError('FILE_TRANSFER_FAILED', response.status);
            if (method === 'GET' && response.body) {
                transfer = true;
                return streamingResponse(response, cleanup, controller, input.signal);
            }
            if (method === 'PUT' && response.body) await response.body.cancel();
            return response;
        } catch (error) {
            if (error instanceof ZynoSuiteError) throw error;
            throw new ZynoSuiteError(input.signal?.aborted ? 'ABORTED' : controller.signal.aborted ? 'TIMEOUT' : 'FILE_TRANSFER_FAILED');
        } finally {
            if (!transfer) cleanup();
        }
    }
}
function isJson(media: string): boolean {
    return media === 'application/json' || media.endsWith('+json');
}

function matchesMediaType(expected: string, actual: string): boolean {
    return expected === actual || expected === '*/*' || (expected.endsWith('/*') && actual.startsWith(expected.slice(0, -1)));
}

function requestBody(operation: OperationMetadata, input: RequestInput, headers: Headers): BodyInit | undefined {
    if (input.body === undefined) return;
    const data = input.body;
    const multipart = 'multipart/form-data';
    const hasFiles = operation.fileFields.some(
        field => data && typeof data === 'object' && Object.hasOwn(data, field) && containsFile((data as Record<string, unknown>)[field])
    );
    const type =
        input.contentType ?? (data instanceof FormData || hasFiles ? multipart : (operation.requestMedia.find(isJson) ?? operation.requestMedia[0]));
    if (!type || !operation.requestMedia.includes(type)) throw new ZynoSuiteError('INVALID_REQUEST_BODY');
    if (type === multipart) {
        if (data instanceof FormData) return data;
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ZynoSuiteError('INVALID_MULTIPART_BODY');
        const form = new FormData();
        const fields = Object.create(null) as Record<string, unknown>;
        for (const [key, value] of Object.entries(data)) {
            if (!operation.fileFields.includes(key) || !containsFile(value)) {
                fields[key] = value;
                continue;
            }
            for (const file of Array.isArray(value) ? value : [value]) {
                if (!(file instanceof Blob)) throw new ZynoSuiteError('INVALID_MULTIPART_BODY');
                form.append(key, file);
            }
        }
        form.set('_payload', stringify(fields));
        return form;
    }
    headers.set('content-type', type);
    if (isJson(type)) return stringify(data);
    if (data instanceof URLSearchParams || data instanceof Blob || data instanceof ArrayBuffer || typeof data === 'string') return data;
    throw new ZynoSuiteError('INVALID_REQUEST_BODY');
}

function containsFile(value: unknown): boolean {
    return value instanceof Blob || (Array.isArray(value) && value.some(file => file instanceof Blob));
}

function stringify(value: unknown): string {
    try {
        return JSON.stringify(value, (_key, item) => {
            if (item instanceof Blob || item instanceof FormData) throw new ZynoSuiteError('INVALID_MULTIPART_BODY');
            return item;
        });
    } catch (error) {
        if (error instanceof ZynoSuiteError) throw error;
        throw new ZynoSuiteError('INVALID_REQUEST_BODY');
    }
}

function streamingResponse(response: Response, cleanup: () => void, controller: AbortController, signal?: AbortSignal): Response {
    const reader = response.body!.getReader();
    let finished = false;
    let target: ReadableStreamDefaultController<Uint8Array>;
    const finish = () => {
        finished = true;
        controller.signal.removeEventListener('abort', abort);
        cleanup();
    };
    const abort = () => {
        if (finished) return;
        finish();
        target.error(new ZynoSuiteError(signal?.aborted ? 'ABORTED' : 'TIMEOUT'));
        void reader.cancel().catch(() => {});
    };
    const stream = new ReadableStream<Uint8Array>({
        start(value) {
            target = value;
            controller.signal.addEventListener('abort', abort, { once: true });
            if (controller.signal.aborted) abort();
        },
        async pull(value) {
            try {
                const next = await reader.read();
                if (finished) return;
                if (next.done) {
                    finish();
                    value.close();
                } else value.enqueue(next.value);
            } catch {
                if (finished) return;
                finish();
                value.error(new ZynoSuiteError(signal?.aborted ? 'ABORTED' : controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR'));
            }
        },
        async cancel() {
            finish();
            await reader.cancel().catch(() => {});
        }
    });
    return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
}
async function pause(delay: number, signal?: AbortSignal): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            reject(new ZynoSuiteError('ABORTED'));
            return;
        }
        const abort = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            reject(new ZynoSuiteError('ABORTED'));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', abort);
            resolve();
        }, delay);
        signal?.addEventListener('abort', abort, { once: true });
    });
}
