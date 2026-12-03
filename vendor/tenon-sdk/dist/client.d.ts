import { type GeneratorDescriptor, type Limits, type RuntimeProfile, type ValuePair } from '@tenon/protocol';
import { TenonSession, type SessionClient, type TenonResult } from './session.js';
export interface TenonHostInfo {
    protocol: 1;
    hostVersion: string;
    runtimes: RuntimeProfile[];
    limits: Limits;
    features: Record<string, boolean>;
}
export interface TenonDebugEvent {
    direction: 'send' | 'receive';
    type: string;
    requestId?: string;
    runId?: string;
    sessionId?: string;
}
export interface TenonHostClientOptions {
    src: string;
    handshakeTimeoutMs?: number;
    requestTimeoutMs?: number;
    runTimeoutMs?: number;
    debug?: boolean;
    container?: HTMLElement;
    onDebug?: (event: TenonDebugEvent) => void;
}
export interface CreateSessionOptions {
    idleTimeoutMs?: number;
}
export declare class TenonHostClient implements SessionClient {
    runTimeoutMs: number;
    private readonly src;
    private readonly handshakeTimeoutMs;
    private readonly requestTimeoutMs;
    private readonly requestedRunTimeoutMs;
    private readonly debug;
    private readonly container;
    private readonly onDebug;
    private iframe;
    private port;
    private readyInfo;
    private connectPromise;
    private readyDeferred;
    private readonly requests;
    private readonly runs;
    private readonly sessions;
    private disposed;
    constructor(options: TenonHostClientOptions);
    get info(): TenonHostInfo | null;
    get connected(): boolean;
    connect(): Promise<TenonHostInfo>;
    createSession(generator: GeneratorDescriptor, options?: CreateSessionOptions): Promise<TenonSession>;
    dispose(): Promise<void>;
    runOnce(sessionId: string, runId: string, values: ValuePair[]): Promise<TenonResult>;
    cancelRun(sessionId: string, runId: string): void;
    disposeSession(sessionId: string): Promise<void>;
    /** @internal */
    sessionExpired(sessionId: string): void;
    private doConnect;
    private waitForLoad;
    private request;
    private resolveRequest;
    private rejectRequest;
    private handleMessage;
    private failRunsForSession;
    private post;
    private postSilently;
    private cleanupTransport;
    private emitDebug;
}
//# sourceMappingURL=client.d.ts.map