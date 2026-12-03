import { TenonHostClient, } from './client.js';
import { TenonError } from './errors.js';
import { TenonSession } from './session.js';
export class TenonGeneratorElement extends HTMLElement {
    static observedAttributes = ['src', 'debug'];
    clientInstance = null;
    sessionInstance = null;
    get client() {
        if (!this.clientInstance) {
            const src = this.getAttribute('src');
            if (!src)
                throw new TenonError('internal', 'tenon-generator requires a src');
            const options = { src, debug: this.hasAttribute('debug') };
            this.clientInstance = new TenonHostClient(options);
        }
        return this.clientInstance;
    }
    get session() {
        return this.sessionInstance;
    }
    async createSession(generator, options = {}) {
        this.sessionInstance = await this.client.createSession(generator, options);
        return this.sessionInstance;
    }
    run(values) {
        if (!this.sessionInstance) {
            return Promise.reject(new TenonError('session-unknown', 'no active tenon-generator session'));
        }
        return this.sessionInstance.run(values);
    }
    cancel() {
        this.sessionInstance?.cancel();
    }
    async dispose() {
        const session = this.sessionInstance;
        this.sessionInstance = null;
        await session?.dispose();
        await this.clientInstance?.dispose();
        this.clientInstance = null;
    }
    disconnectedCallback() {
        void this.dispose();
    }
    attributeChangedCallback(name, oldValue, newValue) {
        if (name !== 'src' || oldValue === newValue || !this.clientInstance)
            return;
        this.sessionInstance = null;
        void this.clientInstance.dispose();
        this.clientInstance = null;
    }
}
export function defineTenonGenerator(tag = 'tenon-generator') {
    if (!customElements.get(tag))
        customElements.define(tag, TenonGeneratorElement);
}
//# sourceMappingURL=web-component.js.map