import type { ErrorCode, ProtocolError } from './errors.js';
import type { Limits } from './limits.js';
export declare const PROTOCOL_VERSION: 1;
export declare const ABI_VERSION: "tenon-generator-v1";
export declare const RUNTIME_NAME: "three";
export declare const RUNTIME_VERSION: "0.180.0";
export type Scalar = string | number | boolean;
export type ValuePair = readonly [key: string, value: Scalar];
export interface RuntimeDescriptor {
    name: typeof RUNTIME_NAME;
    version: string;
}
export interface RuntimeProfile extends RuntimeDescriptor {
    revision: string;
    abi: string;
}
export interface RuntimeFile {
    path: string;
    bytes: number;
    sha256: string;
}
export interface RuntimeManifest extends RuntimeProfile {
    imports: Record<string, string>;
    files: RuntimeFile[];
}
export interface License {
    name: string;
    url?: string;
    notice?: string;
    spdx?: string;
}
export interface Provenance {
    assetId?: string;
    title?: string;
    url?: string;
    metadata?: Record<string, unknown>;
}
export interface GeneratorSource {
    text: string;
    sha256: string;
    kind: 'inline' | 'url';
    url?: string;
    origin?: string;
}
export interface GeneratorDescriptor {
    format: 'javascript-esm';
    formatVersion: 1;
    entry: string;
    source: GeneratorSource;
    runtime: RuntimeDescriptor;
    /** Authoritative HTML import map fragment. Values are absolute HTTPS URLs. */
    imports: Record<string, string>;
    license?: License;
    provenance?: Provenance;
    metadata?: Record<string, unknown>;
}
export interface SessionOptions {
    isolation?: 'fresh';
    idleTimeoutMs?: number;
}
export interface HostInitMessage {
    type: 'host-init';
    protocol: typeof PROTOCOL_VERSION;
    nonce: string;
}
export interface ReadyMessage {
    type: 'ready';
    protocol: typeof PROTOCOL_VERSION;
    nonce: string;
    hostVersion: string;
    runtimes: RuntimeProfile[];
    limits: Limits;
    features: Record<string, boolean>;
    runtimeError?: string;
}
export interface CreateSessionMessage {
    type: 'createSession';
    requestId: string;
    generator: GeneratorDescriptor;
    options?: SessionOptions;
}
export interface SessionReadyMessage {
    type: 'sessionReady';
    requestId: string;
    sessionId: string;
    sourceSha256: string;
    runtime: RuntimeProfile;
    license?: License;
    provenance?: Provenance;
    warnings: string[];
}
export interface RunMessage {
    type: 'run';
    sessionId: string;
    runId: string;
    values: ValuePair[];
}
export interface ProgressMessage {
    type: 'progress';
    runId: string;
    phase: string;
}
export interface GlbStats {
    nodes: number;
    meshes: number;
    primitives: number;
    triangles: number;
    materials: number;
    textures: number;
    images: number;
}
export interface ResultSuccessMessage {
    type: 'result';
    runId: string;
    ok: true;
    glb: ArrayBuffer;
    stats: GlbStats;
    extensionsUsed: string[];
    extensionsRequired: string[];
    warnings: string[];
    runtimeRevision: string;
    sourceSha256: string;
    outputSha256: string;
}
export interface ResultFailureMessage {
    type: 'result';
    runId: string;
    ok: false;
    error: ProtocolError;
}
export type ResultMessage = ResultSuccessMessage | ResultFailureMessage;
export interface CancelMessage {
    type: 'cancel';
    sessionId: string;
    runId?: string;
}
export interface DisposeMessage {
    type: 'dispose';
    sessionId: string;
}
export interface DisposedMessage {
    type: 'disposed';
    sessionId: string;
}
export interface ErrorMessage {
    type: 'error';
    code: ErrorCode;
    message: string;
    retryable: boolean;
    requestId?: string;
    sessionId?: string;
}
export interface SessionExpiredMessage {
    type: 'sessionExpired';
    sessionId: string;
}
export type HostToEmbedderMessage = ReadyMessage | SessionReadyMessage | ProgressMessage | ResultMessage | DisposedMessage | ErrorMessage | SessionExpiredMessage;
export type EmbedderToHostMessage = CreateSessionMessage | RunMessage | CancelMessage | DisposeMessage;
export type ProtocolMessage = HostInitMessage | HostToEmbedderMessage | EmbedderToHostMessage;
//# sourceMappingURL=types.d.ts.map