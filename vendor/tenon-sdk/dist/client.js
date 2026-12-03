import { validateCreateSession, validateDisposed, validateErrorMessage, validateReady, validateResult, validateSessionExpired, validateSessionReady, } from '@tenon/protocol';
import { validateGlb } from '@tenon/output-validator';
import { TenonError } from './errors.js';
import { TenonSession, } from './session.js';
function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}
function isRecord(value) {
    return typeof value === 'object' && value !== null;
}
export class TenonHostClient {
    runTimeoutMs;
    src;
    handshakeTimeoutMs;
    requestTimeoutMs;
    requestedRunTimeoutMs;
    debug;
    container;
    onDebug;
    iframe = null;
    port = null;
    readyInfo = null;
    connectPromise = null;
    readyDeferred = null;
    requests = new Map();
    runs = new Map();
    sessions = new Map();
    disposed = false;
    constructor(options) {
        if (!options.src)
            throw new TenonError('internal', 'src is required');
        this.src = options.src;
        this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? 5_000;
        this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
        this.requestedRunTimeoutMs = options.runTimeoutMs;
        this.runTimeoutMs = options.runTimeoutMs ?? 20_000;
        this.debug = options.debug ?? false;
        this.container = options.container;
        this.onDebug = options.onDebug;
    }
    get info() {
        return this.readyInfo;
    }
    get connected() {
        return this.readyInfo !== null;
    }
    async connect() {
        if (this.readyInfo)
            return this.readyInfo;
        if (this.connectPromise)
            return this.connectPromise;
        const promise = this.doConnect();
        this.connectPromise = promise;
        try {
            return await promise;
        }
        catch (error) {
            this.connectPromise = null;
            throw error;
        }
    }
    async createSession(generator, options = {}) {
        await this.connect();
        const requestId = crypto.randomUUID();
        const message = {
            type: 'createSession',
            requestId,
            generator,
        };
        if (options.idleTimeoutMs !== undefined) {
            message.options = { idleTimeoutMs: options.idleTimeoutMs };
        }
        const validation = validateCreateSession(message);
        if (!validation.ok) {
            throw new TenonError(validation.error.code, validation.error.message, {
                requestId,
                retryable: validation.error.retryable,
            });
        }
        const pending = this.request(requestId, this.requestTimeoutMs);
        this.post(message);
        const response = await pending;
        const ready = validateSessionReady(response);
        if (!ready.ok) {
            throw new TenonError('protocol', 'host returned an invalid sessionReady', {
                requestId,
            });
        }
        const info = {
            id: ready.value.sessionId,
            sourceSha256: ready.value.sourceSha256,
            runtime: ready.value.runtime,
            warnings: ready.value.warnings,
        };
        if (ready.value.license !== undefined)
            info.license = ready.value.license;
        if (ready.value.provenance !== undefined)
            info.provenance = ready.value.provenance;
        const session = new TenonSession(this, info);
        this.sessions.set(session.id, session);
        return session;
    }
    async dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        const error = new TenonError('session-disposed', 'client was disposed');
        for (const [key, pending] of this.requests) {
            clearTimeout(pending.timer);
            this.requests.delete(key);
            pending.reject(error);
        }
        for (const [key, pending] of this.runs) {
            clearTimeout(pending.timer);
            this.runs.delete(key);
            pending.reject(error);
        }
        for (const session of this.sessions.values()) {
            this.postSilently({ type: 'dispose', sessionId: session.id });
        }
        this.sessions.clear();
        this.port?.close();
        this.port = null;
        this.iframe?.remove();
        this.iframe = null;
        this.readyInfo = null;
    }
    async runOnce(sessionId, runId, values) {
        if (!this.port)
            throw new TenonError('internal', 'client is not connected');
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.runs.delete(runId);
                this.cancelRun(sessionId, runId);
                reject(new TenonError('timeout', 'run exceeded the client timeout', {
                    runId,
                    sessionId,
                    retryable: true,
                }));
            }, this.runTimeoutMs);
            this.runs.set(runId, { sessionId, resolve, reject, timer });
            this.post({ type: 'run', sessionId, runId, values });
        });
    }
    cancelRun(sessionId, runId) {
        this.postSilently({ type: 'cancel', sessionId, runId });
    }
    async disposeSession(sessionId) {
        if (!this.port)
            return;
        const key = `dispose:${sessionId}`;
        const pending = this.request(key, this.requestTimeoutMs);
        this.post({ type: 'dispose', sessionId });
        try {
            await pending;
        }
        finally {
            this.sessions.delete(sessionId);
        }
    }
    /** @internal */
    sessionExpired(sessionId) {
        this.sessions.get(sessionId)?.handleExpired();
        this.sessions.delete(sessionId);
        this.failRunsForSession(sessionId, new TenonError('session-expired', 'session expired', { sessionId }));
    }
    async doConnect() {
        if (typeof document === 'undefined') {
            throw new TenonError('internal', 'TenonHostClient requires a browser document');
        }
        let href;
        try {
            href = new URL(this.src, document.baseURI).href;
        }
        catch {
            throw new TenonError('internal', 'src is not a valid URL');
        }
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.title = 'TENON Generator Host';
        iframe.hidden = !this.debug;
        if (this.debug) {
            iframe.width = '360';
            iframe.height = '200';
        }
        iframe.src = href;
        this.iframe = iframe;
        try {
            const loaded = this.waitForLoad(iframe, this.handshakeTimeoutMs);
            (this.container ?? document.body).append(iframe);
            await loaded;
            const channel = new MessageChannel();
            channel.port1.start();
            this.port = channel.port1;
            this.port.addEventListener('message', this.handleMessage);
            const nonce = crypto.randomUUID();
            const ready = createDeferred();
            this.readyDeferred = ready;
            const timer = setTimeout(() => {
                if (this.readyDeferred === ready)
                    this.readyDeferred = null;
                ready.reject(new TenonError('host-ready-timeout', 'host did not become ready'));
            }, this.handshakeTimeoutMs);
            ready.promise
                .finally(() => clearTimeout(timer))
                .catch(() => { });
            this.emitDebug({ direction: 'send', type: 'host-init' });
            iframe.contentWindow?.postMessage({ type: 'host-init', protocol: 1, nonce }, '*', [channel.port2]);
            const response = await ready.promise;
            const parsed = validateReady(response);
            if (!parsed.ok) {
                throw new TenonError('protocol', 'host returned an invalid ready message');
            }
            if (parsed.value.nonce !== nonce) {
                throw new TenonError('protocol', 'host nonce did not match');
            }
            this.readyInfo = {
                protocol: 1,
                hostVersion: parsed.value.hostVersion,
                runtimes: parsed.value.runtimes,
                limits: parsed.value.limits,
                features: parsed.value.features,
            };
            if (this.requestedRunTimeoutMs === undefined) {
                this.runTimeoutMs = parsed.value.limits.runTimeoutMs + 5_000;
            }
            return this.readyInfo;
        }
        catch (error) {
            this.cleanupTransport();
            throw error;
        }
    }
    waitForLoad(iframe, timeoutMs) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                cleanup();
                reject(new TenonError('host-load', 'host iframe did not load'));
            }, timeoutMs);
            const onLoad = () => {
                cleanup();
                resolve();
            };
            const cleanup = () => {
                clearTimeout(timer);
                iframe.removeEventListener('load', onLoad);
            };
            iframe.addEventListener('load', onLoad);
        });
    }
    request(key, timeoutMs) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.requests.delete(key);
                reject(new TenonError('host-ready-timeout', 'host did not reply in time', {
                    requestId: key,
                }));
            }, timeoutMs);
            this.requests.set(key, { resolve, reject, timer });
        });
    }
    resolveRequest(key, message) {
        const pending = this.requests.get(key);
        if (!pending)
            return;
        clearTimeout(pending.timer);
        this.requests.delete(key);
        pending.resolve(message);
    }
    rejectRequest(key, error) {
        const pending = this.requests.get(key);
        if (!pending)
            return;
        clearTimeout(pending.timer);
        this.requests.delete(key);
        pending.reject(error);
    }
    handleMessage = (event) => {
        const data = event.data;
        if (!isRecord(data))
            return;
        const type = typeof data.type === 'string' ? data.type : 'unknown';
        this.emitDebug({
            direction: 'receive',
            type,
            ...(typeof data.requestId === 'string' ? { requestId: data.requestId } : {}),
            ...(typeof data.runId === 'string' ? { runId: data.runId } : {}),
            ...(typeof data.sessionId === 'string' ? { sessionId: data.sessionId } : {}),
        });
        if (type === 'ready') {
            const ready = this.readyDeferred;
            if (!ready)
                return;
            this.readyDeferred = null;
            ready.resolve(data);
            return;
        }
        if (type === 'sessionReady') {
            const requestId = typeof data.requestId === 'string' ? data.requestId : '';
            this.resolveRequest(requestId, data);
            return;
        }
        if (type === 'result') {
            const runId = typeof data.runId === 'string' ? data.runId : '';
            const pending = this.runs.get(runId);
            if (!pending)
                return;
            const parsed = validateResult(data);
            clearTimeout(pending.timer);
            this.runs.delete(runId);
            if (!parsed.ok) {
                pending.reject(new TenonError('protocol', 'host returned an invalid result', {
                    runId,
                    sessionId: pending.sessionId,
                }));
                return;
            }
            if (!parsed.value.ok) {
                pending.reject(new TenonError(parsed.value.error.code, parsed.value.error.message, {
                    runId,
                    sessionId: pending.sessionId,
                    retryable: parsed.value.error.retryable,
                }));
                return;
            }
            const inspected = validateGlb(parsed.value.glb);
            if (!inspected.ok) {
                pending.reject(new TenonError(inspected.error.code, inspected.error.message, {
                    runId,
                    sessionId: pending.sessionId,
                }));
                return;
            }
            pending.resolve({
                glb: parsed.value.glb,
                stats: parsed.value.stats,
                extensionsUsed: parsed.value.extensionsUsed,
                extensionsRequired: parsed.value.extensionsRequired,
                warnings: parsed.value.warnings,
                runtimeRevision: parsed.value.runtimeRevision,
                sourceSha256: parsed.value.sourceSha256,
                outputSha256: parsed.value.outputSha256,
            });
            return;
        }
        if (type === 'error') {
            const parsed = validateErrorMessage(data);
            if (!parsed.ok) {
                if (this.readyDeferred) {
                    const ready = this.readyDeferred;
                    this.readyDeferred = null;
                    ready.reject(new TenonError('protocol', 'host returned an invalid error'));
                }
                return;
            }
            const options = { retryable: parsed.value.retryable };
            if (parsed.value.requestId !== undefined)
                options.requestId = parsed.value.requestId;
            if (parsed.value.sessionId !== undefined)
                options.sessionId = parsed.value.sessionId;
            const error = new TenonError(parsed.value.code, parsed.value.message, options);
            if (parsed.value.requestId !== undefined) {
                this.rejectRequest(parsed.value.requestId, error);
            }
            if (parsed.value.sessionId !== undefined) {
                this.sessions.get(parsed.value.sessionId)?.handleHostError(error);
                this.failRunsForSession(parsed.value.sessionId, error);
            }
            else if (this.readyDeferred) {
                const ready = this.readyDeferred;
                this.readyDeferred = null;
                ready.reject(error);
            }
            return;
        }
        if (type === 'disposed') {
            const parsed = validateDisposed(data);
            if (!parsed.ok)
                return;
            this.resolveRequest(`dispose:${parsed.value.sessionId}`, data);
            this.sessions.delete(parsed.value.sessionId);
            return;
        }
        if (type === 'sessionExpired') {
            const parsed = validateSessionExpired(data);
            if (!parsed.ok)
                return;
            this.sessionExpired(parsed.value.sessionId);
        }
    };
    failRunsForSession(sessionId, error) {
        for (const [runId, pending] of this.runs) {
            if (pending.sessionId !== sessionId)
                continue;
            clearTimeout(pending.timer);
            this.runs.delete(runId);
            pending.reject(error);
        }
    }
    post(message, transfer = []) {
        if (!this.port)
            throw new TenonError('internal', 'client is not connected');
        const record = message;
        const type = typeof record.type === 'string' ? record.type : 'unknown';
        this.emitDebug({
            direction: 'send',
            type,
            ...(typeof record.requestId === 'string' ? { requestId: record.requestId } : {}),
            ...(typeof record.runId === 'string' ? { runId: record.runId } : {}),
            ...(typeof record.sessionId === 'string' ? { sessionId: record.sessionId } : {}),
        });
        this.port.postMessage(message, transfer);
    }
    postSilently(message) {
        try {
            this.post(message);
        }
        catch {
            // A closed transport is a no-op for best-effort cancel/dispose.
        }
    }
    cleanupTransport() {
        this.port?.close();
        this.port = null;
        this.iframe?.remove();
        this.iframe = null;
        this.readyDeferred = null;
    }
    emitDebug(event) {
        if (this.debug || this.onDebug)
            this.onDebug?.(event);
    }
}
//# sourceMappingURL=client.js.map