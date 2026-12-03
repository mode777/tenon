import type { ErrorCode } from '@tenon/protocol';
export interface TenonErrorOptions {
    retryable?: boolean;
    requestId?: string;
    runId?: string;
    sessionId?: string;
}
export declare class TenonError extends Error {
    readonly code: ErrorCode;
    readonly retryable: boolean;
    readonly requestId: string | undefined;
    readonly runId: string | undefined;
    readonly sessionId: string | undefined;
    constructor(code: ErrorCode, message: string, options?: TenonErrorOptions);
}
export declare function isTenonError(value: unknown): value is TenonError;
//# sourceMappingURL=errors.d.ts.map