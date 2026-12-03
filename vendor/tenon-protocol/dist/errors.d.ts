export declare const ERROR_CODES: readonly ["protocol", "protocol-unsupported", "host-load", "host-ready-timeout", "session-unknown", "session-expired", "session-disposed", "busy", "cancelled", "timeout", "source-missing", "source-size", "source-hash", "runtime-unsupported", "runtime-load", "import", "entry-missing", "generator", "abi-output", "abi-scene", "material", "export", "output-size", "output-invalid", "output-uri", "output-extension", "output-animations", "output-extras", "output-structure", "internal"];
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface ProtocolError {
    code: ErrorCode;
    message: string;
    retryable: boolean;
}
export declare function isErrorCode(value: unknown): value is ErrorCode;
export declare function makeError(code: ErrorCode, message: string, retryable?: boolean): ProtocolError;
//# sourceMappingURL=errors.d.ts.map