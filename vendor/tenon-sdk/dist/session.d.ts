import type { GlbStats, License, Provenance, RuntimeProfile, ValuePair } from '@tenon/protocol';
import { TenonError } from './errors.js';
export interface TenonResult {
    glb: ArrayBuffer;
    stats: GlbStats;
    extensionsUsed: string[];
    extensionsRequired: string[];
    warnings: string[];
    runtimeRevision: string;
    sourceSha256: string;
    outputSha256: string;
}
export interface SessionInfo {
    id: string;
    sourceSha256: string;
    runtime: RuntimeProfile;
    license?: License;
    provenance?: Provenance;
    warnings: string[];
}
export interface SessionClient {
    readonly runTimeoutMs: number;
    runOnce(sessionId: string, runId: string, values: ValuePair[]): Promise<TenonResult>;
    cancelRun(sessionId: string, runId: string): void;
    disposeSession(sessionId: string): Promise<void>;
}
export declare class TenonSession {
    readonly id: string;
    readonly sourceSha256: string;
    readonly runtime: RuntimeProfile;
    readonly license: License | undefined;
    readonly provenance: Provenance | undefined;
    readonly warnings: string[];
    private readonly client;
    private active;
    private pending;
    private disposed;
    private expired;
    constructor(client: SessionClient, info: SessionInfo);
    get state(): 'ready' | 'running' | 'disposed' | 'expired';
    run(values: ValuePair[]): Promise<TenonResult>;
    cancel(): void;
    dispose(): Promise<void>;
    /** @internal */
    handleExpired(): void;
    /** @internal */
    handleHostError(error: TenonError): void;
    private begin;
    private finishActive;
    private rejectPending;
}
//# sourceMappingURL=session.d.ts.map