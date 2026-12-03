export const ERROR_CODES = [
    'protocol',
    'protocol-unsupported',
    'host-load',
    'host-ready-timeout',
    'session-unknown',
    'session-expired',
    'session-disposed',
    'busy',
    'cancelled',
    'timeout',
    'source-missing',
    'source-size',
    'source-hash',
    'runtime-unsupported',
    'runtime-load',
    'import',
    'entry-missing',
    'generator',
    'abi-output',
    'abi-scene',
    'material',
    'export',
    'output-size',
    'output-invalid',
    'output-uri',
    'output-extension',
    'output-animations',
    'output-extras',
    'output-structure',
    'internal',
];
export function isErrorCode(value) {
    return typeof value === 'string' && ERROR_CODES.includes(value);
}
export function makeError(code, message, retryable = false) {
    return { code, message, retryable };
}
//# sourceMappingURL=errors.js.map