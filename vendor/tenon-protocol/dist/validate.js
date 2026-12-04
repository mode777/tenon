import { isErrorCode, makeError } from './errors.js';
import { isLowercaseSha256, utf8ByteLength } from './hash.js';
import { DEFAULT_LIMITS } from './limits.js';
import { PROTOCOL_VERSION, } from './types.js';
class Invalid extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'Invalid';
        this.code = code;
    }
}
function attempt(fn) {
    try {
        return { ok: true, value: fn() };
    }
    catch (error) {
        if (error instanceof Invalid) {
            return { ok: false, error: makeError(error.code, error.message) };
        }
        throw error;
    }
}
function check(condition, message, code = 'protocol') {
    if (!condition)
        throw new Invalid(code, message);
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function expectRecord(value, path) {
    check(isRecord(value), `${path} must be an object`);
    return value;
}
function expectArray(value, path) {
    check(Array.isArray(value), `${path} must be an array`);
    return value;
}
function expectString(value, path, options = {}) {
    check(typeof value === 'string', `${path} must be a string`);
    const min = options.min ?? 1;
    const max = options.max ?? Number.POSITIVE_INFINITY;
    check(value.length >= min, `${path} must have at least ${min} character(s)`);
    check(value.length <= max, `${path} must have at most ${max} character(s)`);
    return value;
}
function expectOptionalString(record, key, path, options = {}) {
    const value = record[key];
    if (value === undefined)
        return undefined;
    return expectString(value, `${path}.${key}`, options);
}
function expectFiniteNumber(value, path) {
    check(typeof value === 'number' && Number.isFinite(value), `${path} must be a finite number`);
    return value;
}
function expectNonNegativeNumber(value, path) {
    const number = expectFiniteNumber(value, path);
    check(number >= 0, `${path} must be non-negative`);
    return number;
}
function expectBoolean(value, path) {
    check(typeof value === 'boolean', `${path} must be a boolean`);
    return value;
}
function expectScalar(value, path) {
    if (typeof value === 'string' || typeof value === 'boolean')
        return value;
    if (typeof value === 'number') {
        check(Number.isFinite(value), `${path} must be a finite number`);
        return value;
    }
    throw new Invalid('protocol', `${path} must be a string, finite number or boolean`);
}
function expectMetadata(value, path) {
    return expectRecord(value, path);
}
function expectLicense(value, path) {
    const record = expectRecord(value, path);
    const name = expectString(record.name, `${path}.name`);
    const license = { name };
    const url = expectOptionalString(record, 'url', path);
    if (url !== undefined)
        license.url = url;
    const notice = expectOptionalString(record, 'notice', path);
    if (notice !== undefined)
        license.notice = notice;
    const spdx = expectOptionalString(record, 'spdx', path);
    if (spdx !== undefined)
        license.spdx = spdx;
    return license;
}
function expectProvenance(value, path) {
    const record = expectRecord(value, path);
    const provenance = {};
    const assetId = expectOptionalString(record, 'assetId', path);
    if (assetId !== undefined)
        provenance.assetId = assetId;
    const title = expectOptionalString(record, 'title', path);
    if (title !== undefined)
        provenance.title = title;
    const url = expectOptionalString(record, 'url', path);
    if (url !== undefined)
        provenance.url = url;
    if (record.metadata !== undefined) {
        provenance.metadata = expectMetadata(record.metadata, `${path}.metadata`);
    }
    return provenance;
}
function expectSource(value, path, limits) {
    const record = expectRecord(value, path);
    if (record.text === undefined || record.text === '') {
        throw new Invalid('source-missing', `${path}.text is required`);
    }
    const text = expectString(record.text, `${path}.text`);
    check(utf8ByteLength(text) <= limits.sourceBytes, `${path}.text exceeds ${limits.sourceBytes} UTF-8 bytes`, 'source-size');
    const sha256 = expectString(record.sha256, `${path}.sha256`, { min: 64, max: 64 });
    check(isLowercaseSha256(sha256), `${path}.sha256 must be 64 lowercase hexadecimal characters`);
    const kind = expectString(record.kind, `${path}.kind`);
    check(kind === 'inline' || kind === 'url', `${path}.kind must be "inline" or "url"`);
    const url = expectOptionalString(record, 'url', path);
    if (kind === 'url') {
        check(url !== undefined, `${path}.url is required when kind is "url"`);
        check(url.startsWith('https://'), `${path}.url must be an absolute https URL`);
    }
    const origin = expectOptionalString(record, 'origin', path);
    const source = { text, sha256, kind };
    if (url !== undefined)
        source.url = url;
    if (origin !== undefined)
        source.origin = origin;
    return source;
}
function expectImportKey(key, path, limits) {
    check(key.length > 0, `${path} must not be empty`);
    check(key.length <= limits.importKeyChars, `${path} exceeds ${limits.importKeyChars} characters`);
    check(key.trim() === key, `${path} must not have leading or trailing whitespace`);
    check(!/[\u0000-\u001f\u007f]/.test(key), `${path} must not contain control characters`);
    return key;
}
function expectImportUrl(value, path, limits) {
    const url = expectString(value, path, { max: limits.importUrlChars });
    check(!/\s/.test(url), `${path} must not contain whitespace`);
    check(/^https:\/\//i.test(url), `${path} must be an absolute https URL`);
    let parsed;
    try {
        parsed = new URL(url);
    }
    catch {
        throw new Invalid('protocol', `${path} must be an absolute https URL`);
    }
    check(parsed.protocol === 'https:', `${path} must be an absolute https URL`);
    check(parsed.hostname !== '', `${path} must include a host`);
    check(parsed.username === '' && parsed.password === '', `${path} must not include URL credentials`);
    return url;
}
function expectImports(value, path, limits) {
    const record = expectRecord(value, path);
    const keys = Object.keys(record);
    check(keys.length > 0, `${path} must contain at least one entry`);
    check(keys.length <= limits.importEntries, `${path} exceeds ${limits.importEntries} entries`);
    const imports = Object.create(null);
    for (const key of keys) {
        const keyPath = `${path}[${JSON.stringify(key)}]`;
        expectImportKey(key, keyPath, limits);
        check(key !== '__proto__' && key !== 'constructor' && key !== 'prototype', `${keyPath} is not an allowed import key`);
        const url = expectImportUrl(record[key], keyPath, limits);
        if (key.endsWith('/')) {
            check(url.endsWith('/'), `${keyPath} must end with "/" for a prefix entry`);
        }
        imports[key] = url;
    }
    return imports;
}
function expectRuntimeDescriptor(value, path) {
    const record = expectRecord(value, path);
    const name = expectString(record.name, `${path}.name`);
    check(name === 'three', `${path}.name must be "three" for v1`);
    const version = expectString(record.version, `${path}.version`);
    return { name: 'three', version };
}
function expectRuntimeProfile(value, path) {
    const record = expectRecord(value, path);
    const runtime = expectRuntimeDescriptor(record, path);
    const revision = expectString(record.revision, `${path}.revision`);
    const abi = expectString(record.abi, `${path}.abi`);
    return { ...runtime, revision, abi };
}
function expectGenerator(value, path, limits) {
    const record = expectRecord(value, path);
    const format = expectString(record.format, `${path}.format`);
    check(format === 'javascript-esm', `${path}.format must be "javascript-esm"`);
    check(record.formatVersion === 1, `${path}.formatVersion must be 1`);
    const entry = expectString(record.entry, `${path}.entry`, { max: 256 });
    const source = expectSource(record.source, `${path}.source`, limits);
    const runtime = expectRuntimeDescriptor(record.runtime, `${path}.runtime`);
    const imports = expectImports(record.imports, `${path}.imports`, limits);
    const generator = {
        format: 'javascript-esm',
        formatVersion: 1,
        entry,
        source,
        runtime,
        imports,
    };
    if (record.license !== undefined)
        generator.license = expectLicense(record.license, `${path}.license`);
    if (record.provenance !== undefined) {
        generator.provenance = expectProvenance(record.provenance, `${path}.provenance`);
    }
    if (record.metadata !== undefined) {
        generator.metadata = expectMetadata(record.metadata, `${path}.metadata`);
    }
    return generator;
}
function expectOptions(value, path) {
    const record = expectRecord(value, path);
    const options = {};
    if (record.isolation !== undefined) {
        const isolation = expectString(record.isolation, `${path}.isolation`);
        check(isolation === 'fresh', `${path}.isolation must be "fresh" in v1`);
        options.isolation = 'fresh';
    }
    if (record.idleTimeoutMs !== undefined) {
        const idleTimeoutMs = expectFiniteNumber(record.idleTimeoutMs, `${path}.idleTimeoutMs`);
        check(idleTimeoutMs > 0, `${path}.idleTimeoutMs must be positive`);
        options.idleTimeoutMs = idleTimeoutMs;
    }
    return options;
}
function expectValues(value, path, limits) {
    const entries = expectArray(value, path);
    check(entries.length <= limits.values, `${path} exceeds ${limits.values} entries`);
    const seen = new Set();
    const pairs = [];
    entries.forEach((entry, index) => {
        const entryPath = `${path}[${index}]`;
        check(Array.isArray(entry) && entry.length === 2, `${entryPath} must be a [key, value] pair`);
        const key = expectString(entry[0], `${entryPath}[0]`, { max: 128 });
        check(/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key), `${entryPath}[0] must match ^[A-Za-z_][A-Za-z0-9_.-]*$`);
        check(!seen.has(key), `${entryPath}[0] duplicates key "${key}"`);
        seen.add(key);
        const scalar = expectScalar(entry[1], `${entryPath}[1]`);
        pairs.push([key, scalar]);
    });
    return pairs;
}
export function validateValues(input, limits = DEFAULT_LIMITS) {
    return attempt(() => expectValues(input, 'values', limits));
}
export function validateImports(input, limits = DEFAULT_LIMITS) {
    return attempt(() => expectImports(input, 'imports', limits));
}
export function validateHostInit(input) {
    return attempt(() => {
        const record = expectRecord(input, 'host-init');
        check(record.type === 'host-init', 'message.type must be "host-init"');
        check(record.protocol === PROTOCOL_VERSION, 'message.protocol must be 1', 'protocol-unsupported');
        const nonce = expectString(record.nonce, 'host-init.nonce');
        return { type: 'host-init', protocol: PROTOCOL_VERSION, nonce };
    });
}
export function validateCreateSession(input, limits = DEFAULT_LIMITS) {
    return attempt(() => {
        const record = expectRecord(input, 'createSession');
        check(record.type === 'createSession', 'message.type must be "createSession"');
        const requestId = expectString(record.requestId, 'createSession.requestId');
        const generator = expectGenerator(record.generator, 'createSession.generator', limits);
        const message = { type: 'createSession', requestId, generator };
        if (record.options !== undefined) {
            message.options = expectOptions(record.options, 'createSession.options');
        }
        return message;
    });
}
function expectWarnings(value, path) {
    if (value === undefined)
        return [];
    return expectArray(value, path).map((item, index) => expectString(item, `${path}[${index}]`));
}
export function validateSessionReady(input) {
    return attempt(() => {
        const record = expectRecord(input, 'sessionReady');
        check(record.type === 'sessionReady', 'message.type must be "sessionReady"');
        const requestId = expectString(record.requestId, 'sessionReady.requestId');
        const sessionId = expectString(record.sessionId, 'sessionReady.sessionId');
        const sourceSha256 = expectString(record.sourceSha256, 'sessionReady.sourceSha256', {
            min: 64,
            max: 64,
        });
        check(isLowercaseSha256(sourceSha256), 'sessionReady.sourceSha256 must be 64 lowercase hex characters');
        const runtime = expectRuntimeProfile(record.runtime, 'sessionReady.runtime');
        const warnings = expectWarnings(record.warnings, 'sessionReady.warnings');
        const message = {
            type: 'sessionReady',
            requestId,
            sessionId,
            sourceSha256,
            runtime,
            warnings,
        };
        if (record.license !== undefined) {
            message.license = expectLicense(record.license, 'sessionReady.license');
        }
        if (record.provenance !== undefined) {
            message.provenance = expectProvenance(record.provenance, 'sessionReady.provenance');
        }
        return message;
    });
}
export function validateDisposed(input) {
    return attempt(() => {
        const record = expectRecord(input, 'disposed');
        check(record.type === 'disposed', 'message.type must be "disposed"');
        const sessionId = expectString(record.sessionId, 'disposed.sessionId');
        return { type: 'disposed', sessionId };
    });
}
export function validateSessionExpired(input) {
    return attempt(() => {
        const record = expectRecord(input, 'sessionExpired');
        check(record.type === 'sessionExpired', 'message.type must be "sessionExpired"');
        const sessionId = expectString(record.sessionId, 'sessionExpired.sessionId');
        return { type: 'sessionExpired', sessionId };
    });
}
export function validateErrorMessage(input) {
    return attempt(() => {
        const record = expectRecord(input, 'error');
        check(record.type === 'error', 'message.type must be "error"');
        const code = record.code;
        check(isErrorCode(code), 'error.code must be a documented error code');
        const message = expectString(record.message, 'error.message');
        const retryable = expectBoolean(record.retryable, 'error.retryable');
        const error = { type: 'error', code, message, retryable };
        const requestId = expectOptionalString(record, 'requestId', 'error');
        if (requestId !== undefined)
            error.requestId = requestId;
        const sessionId = expectOptionalString(record, 'sessionId', 'error');
        if (sessionId !== undefined)
            error.sessionId = sessionId;
        return error;
    });
}
export function validateRun(input, limits = DEFAULT_LIMITS) {
    return attempt(() => {
        const record = expectRecord(input, 'run');
        check(record.type === 'run', 'message.type must be "run"');
        const sessionId = expectString(record.sessionId, 'run.sessionId');
        const runId = expectString(record.runId, 'run.runId');
        const values = expectValues(record.values, 'run.values', limits);
        return { type: 'run', sessionId, runId, values };
    });
}
export function validateCancel(input) {
    return attempt(() => {
        const record = expectRecord(input, 'cancel');
        check(record.type === 'cancel', 'message.type must be "cancel"');
        const sessionId = expectString(record.sessionId, 'cancel.sessionId');
        const runId = expectOptionalString(record, 'runId', 'cancel');
        const message = { type: 'cancel', sessionId };
        if (runId !== undefined)
            message.runId = runId;
        return message;
    });
}
export function validateDispose(input) {
    return attempt(() => {
        const record = expectRecord(input, 'dispose');
        check(record.type === 'dispose', 'message.type must be "dispose"');
        const sessionId = expectString(record.sessionId, 'dispose.sessionId');
        return { type: 'dispose', sessionId };
    });
}
function expectLimits(value, path) {
    const record = expectRecord(value, path);
    const limits = {
        sourceBytes: expectNonNegativeNumber(record.sourceBytes, `${path}.sourceBytes`),
        glbBytes: expectNonNegativeNumber(record.glbBytes, `${path}.glbBytes`),
        values: expectNonNegativeNumber(record.values, `${path}.values`),
        importEntries: expectNonNegativeNumber(record.importEntries, `${path}.importEntries`),
        importKeyChars: expectNonNegativeNumber(record.importKeyChars, `${path}.importKeyChars`),
        importUrlChars: expectNonNegativeNumber(record.importUrlChars, `${path}.importUrlChars`),
        loadTimeoutMs: expectNonNegativeNumber(record.loadTimeoutMs, `${path}.loadTimeoutMs`),
        runTimeoutMs: expectNonNegativeNumber(record.runTimeoutMs, `${path}.runTimeoutMs`),
        sessionIdleTimeoutMs: expectNonNegativeNumber(record.sessionIdleTimeoutMs, `${path}.sessionIdleTimeoutMs`),
        activeRunsPerSession: expectNonNegativeNumber(record.activeRunsPerSession, `${path}.activeRunsPerSession`),
        jsonChunkBytes: expectNonNegativeNumber(record.jsonChunkBytes, `${path}.jsonChunkBytes`),
        nodes: expectNonNegativeNumber(record.nodes, `${path}.nodes`),
        meshes: expectNonNegativeNumber(record.meshes, `${path}.meshes`),
        primitives: expectNonNegativeNumber(record.primitives, `${path}.primitives`),
        triangles: expectNonNegativeNumber(record.triangles, `${path}.triangles`),
        materials: expectNonNegativeNumber(record.materials, `${path}.materials`),
        textures: expectNonNegativeNumber(record.textures, `${path}.textures`),
        images: expectNonNegativeNumber(record.images, `${path}.images`),
        accessors: expectNonNegativeNumber(record.accessors, `${path}.accessors`),
    };
    check(limits.activeRunsPerSession === 1, `${path}.activeRunsPerSession must be 1 in v1`);
    return limits;
}
export function validateReady(input) {
    return attempt(() => {
        const record = expectRecord(input, 'ready');
        check(record.type === 'ready', 'message.type must be "ready"');
        check(record.protocol === PROTOCOL_VERSION, 'message.protocol must be 1', 'protocol-unsupported');
        const nonce = expectString(record.nonce, 'ready.nonce');
        const hostVersion = expectString(record.hostVersion, 'ready.hostVersion');
        const runtimes = expectArray(record.runtimes, 'ready.runtimes').map((runtime, index) => expectRuntimeProfile(runtime, `ready.runtimes[${index}]`));
        check(runtimes.length > 0, 'ready.runtimes must advertise at least one profile');
        const limits = expectLimits(record.limits, 'ready.limits');
        const featuresRecord = expectRecord(record.features, 'ready.features');
        const features = {};
        for (const [key, value] of Object.entries(featuresRecord)) {
            features[key] = expectBoolean(value, `ready.features.${key}`);
        }
        const message = {
            type: 'ready',
            protocol: PROTOCOL_VERSION,
            nonce,
            hostVersion,
            runtimes,
            limits,
            features,
        };
        if (record.runtimeError !== undefined) {
            message.runtimeError = expectString(record.runtimeError, 'ready.runtimeError');
        }
        return message;
    });
}
function expectStats(value, path) {
    const record = expectRecord(value, path);
    return {
        nodes: expectNonNegativeNumber(record.nodes, `${path}.nodes`),
        meshes: expectNonNegativeNumber(record.meshes, `${path}.meshes`),
        primitives: expectNonNegativeNumber(record.primitives, `${path}.primitives`),
        triangles: expectNonNegativeNumber(record.triangles, `${path}.triangles`),
        materials: expectNonNegativeNumber(record.materials, `${path}.materials`),
        textures: expectNonNegativeNumber(record.textures, `${path}.textures`),
        images: expectNonNegativeNumber(record.images, `${path}.images`),
    };
}
function expectStringArray(value, path) {
    return expectArray(value, path).map((item, index) => expectString(item, `${path}[${index}]`));
}
export function validateResult(input) {
    return attempt(() => {
        const record = expectRecord(input, 'result');
        check(record.type === 'result', 'message.type must be "result"');
        const runId = expectString(record.runId, 'result.runId');
        const ok = expectBoolean(record.ok, 'result.ok');
        if (!ok) {
            const error = expectRecord(record.error, 'result.error');
            const code = error.code;
            check(isErrorCode(code), 'result.error.code must be a documented error code');
            const message = expectString(error.message, 'result.error.message');
            const retryable = expectBoolean(error.retryable, 'result.error.retryable');
            return { type: 'result', runId, ok: false, error: { code, message, retryable } };
        }
        check(record.glb instanceof ArrayBuffer, 'result.glb must be an ArrayBuffer');
        const stats = expectStats(record.stats, 'result.stats');
        const extensionsUsed = expectStringArray(record.extensionsUsed, 'result.extensionsUsed');
        const extensionsRequired = expectStringArray(record.extensionsRequired, 'result.extensionsRequired');
        const warnings = expectStringArray(record.warnings, 'result.warnings');
        const runtimeRevision = expectString(record.runtimeRevision, 'result.runtimeRevision');
        const sourceSha256 = expectString(record.sourceSha256, 'result.sourceSha256', {
            min: 64,
            max: 64,
        });
        check(isLowercaseSha256(sourceSha256), 'result.sourceSha256 must be 64 lowercase hex characters');
        const outputSha256 = expectString(record.outputSha256, 'result.outputSha256', {
            min: 64,
            max: 64,
        });
        check(isLowercaseSha256(outputSha256), 'result.outputSha256 must be 64 lowercase hex characters');
        return {
            type: 'result',
            runId,
            ok: true,
            glb: record.glb,
            stats,
            extensionsUsed,
            extensionsRequired,
            warnings,
            runtimeRevision,
            sourceSha256,
            outputSha256,
        };
    });
}
const MESSAGE_TYPES = new Set([
    'host-init',
    'ready',
    'createSession',
    'sessionReady',
    'run',
    'progress',
    'result',
    'cancel',
    'dispose',
    'disposed',
    'error',
    'sessionExpired',
]);
export function isKnownMessageType(value) {
    return typeof value === 'string' && MESSAGE_TYPES.has(value);
}
//# sourceMappingURL=validate.js.map