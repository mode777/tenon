import { TenonError } from './errors.js';
function createDeferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}
export class TenonSession {
    id;
    sourceSha256;
    runtime;
    license;
    provenance;
    warnings;
    client;
    active = null;
    pending = null;
    disposed = false;
    expired = false;
    constructor(client, info) {
        this.client = client;
        this.id = info.id;
        this.sourceSha256 = info.sourceSha256;
        this.runtime = info.runtime;
        this.license = info.license;
        this.provenance = info.provenance;
        this.warnings = info.warnings;
    }
    get state() {
        if (this.disposed)
            return 'disposed';
        if (this.expired)
            return 'expired';
        return this.active ? 'running' : 'ready';
    }
    run(values) {
        if (this.disposed) {
            return Promise.reject(new TenonError('session-disposed', 'session was disposed', {
                sessionId: this.id,
            }));
        }
        if (this.expired) {
            return Promise.reject(new TenonError('session-expired', 'session expired', { sessionId: this.id }));
        }
        if (this.active) {
            if (!this.pending) {
                this.pending = { values, deferred: createDeferred() };
            }
            else {
                this.pending.values = values;
            }
            return this.pending.deferred.promise;
        }
        return this.begin(values);
    }
    cancel() {
        if (this.active)
            this.client.cancelRun(this.id, this.active.runId);
        const pending = this.pending;
        this.pending = null;
        pending?.deferred.reject(new TenonError('cancelled', 'run cancelled', { sessionId: this.id }));
    }
    async dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        const error = new TenonError('session-disposed', 'session was disposed', {
            sessionId: this.id,
        });
        if (this.active) {
            this.client.cancelRun(this.id, this.active.runId);
            this.active.reject(error);
            this.active = null;
        }
        this.rejectPending(error);
        await this.client.disposeSession(this.id).catch(() => { });
    }
    /** @internal */
    handleExpired() {
        this.expired = true;
        const error = new TenonError('session-expired', 'session expired', {
            sessionId: this.id,
        });
        if (this.active) {
            this.active.reject(error);
            this.active = null;
        }
        this.rejectPending(error);
    }
    /** @internal */
    handleHostError(error) {
        this.rejectPending(error);
    }
    begin(values) {
        const runId = crypto.randomUUID();
        const deferred = createDeferred();
        this.client.runOnce(this.id, runId, values).then(deferred.resolve, deferred.reject);
        this.active = { runId, promise: deferred.promise, reject: deferred.reject };
        deferred.promise
            .then(() => this.finishActive(), () => this.finishActive())
            .catch(() => { });
        return deferred.promise;
    }
    finishActive() {
        this.active = null;
        if (!this.pending || this.disposed || this.expired)
            return;
        const pending = this.pending;
        this.pending = null;
        this.begin(pending.values).then(pending.deferred.resolve, pending.deferred.reject);
    }
    rejectPending(error) {
        const pending = this.pending;
        this.pending = null;
        pending?.deferred.reject(error);
    }
}
//# sourceMappingURL=session.js.map