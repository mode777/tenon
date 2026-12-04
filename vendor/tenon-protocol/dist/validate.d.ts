import { type ProtocolError } from './errors.js';
import { type Limits } from './limits.js';
import { type CancelMessage, type CreateSessionMessage, type DisposeMessage, type DisposedMessage, type ErrorMessage, type HostInitMessage, type ReadyMessage, type ResultMessage, type RunMessage, type SessionExpiredMessage, type SessionReadyMessage, type ValuePair } from './types.js';
export type Validation<T> = {
    ok: true;
    value: T;
} | {
    ok: false;
    error: ProtocolError;
};
export declare function validateValues(input: unknown, limits?: Limits): Validation<ValuePair[]>;
export declare function validateImports(input: unknown, limits?: Limits): Validation<Record<string, string>>;
export declare function validateHostInit(input: unknown): Validation<HostInitMessage>;
export declare function validateCreateSession(input: unknown, limits?: Limits): Validation<CreateSessionMessage>;
export declare function validateSessionReady(input: unknown): Validation<SessionReadyMessage>;
export declare function validateDisposed(input: unknown): Validation<DisposedMessage>;
export declare function validateSessionExpired(input: unknown): Validation<SessionExpiredMessage>;
export declare function validateErrorMessage(input: unknown): Validation<ErrorMessage>;
export declare function validateRun(input: unknown, limits?: Limits): Validation<RunMessage>;
export declare function validateCancel(input: unknown): Validation<CancelMessage>;
export declare function validateDispose(input: unknown): Validation<DisposeMessage>;
export declare function validateReady(input: unknown): Validation<ReadyMessage>;
export declare function validateResult(input: unknown): Validation<ResultMessage>;
export declare function isKnownMessageType(value: unknown): value is string;
//# sourceMappingURL=validate.d.ts.map