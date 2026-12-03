import type { GeneratorDescriptor, ValuePair } from '@tenon/protocol';
import { TenonHostClient, type CreateSessionOptions } from './client.js';
import { TenonSession, type TenonResult } from './session.js';
export declare class TenonGeneratorElement extends HTMLElement {
    static observedAttributes: string[];
    private clientInstance;
    private sessionInstance;
    get client(): TenonHostClient;
    get session(): TenonSession | null;
    createSession(generator: GeneratorDescriptor, options?: CreateSessionOptions): Promise<TenonSession>;
    run(values: ValuePair[]): Promise<TenonResult>;
    cancel(): void;
    dispose(): Promise<void>;
    disconnectedCallback(): void;
    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void;
}
export declare function defineTenonGenerator(tag?: string): void;
//# sourceMappingURL=web-component.d.ts.map