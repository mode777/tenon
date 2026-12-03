export class TenonError extends Error {
    code;
    retryable;
    requestId;
    runId;
    sessionId;
    constructor(code, message, options = {}) {
        super(message);
        this.name = 'TenonError';
        this.code = code;
        this.retryable = options.retryable ?? false;
        this.requestId = options.requestId;
        this.runId = options.runId;
        this.sessionId = options.sessionId;
    }
}
export function isTenonError(value) {
    return value instanceof TenonError;
}
//# sourceMappingURL=errors.js.map