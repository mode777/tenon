# @tenon/sdk

Typed embedder client for the TENON Generator Host. It creates the hidden host iframe, performs the `host-init` handshake, exposes sessions and coalesces rapid runs to the latest values.

## Usage

```ts
import { TenonHostClient, TenonError } from '@tenon/sdk';

const client = new TenonHostClient({
  src: 'https://generator.example/v1/embed.html',
});

const session = await client.createSession({
  format: 'javascript-esm',
  formatVersion: 1,
  entry: 'entry',
  source: {
    text: sourceText,
    sha256: sourceSha256,
    kind: 'inline',
  },
  runtime: { name: 'three', version: '0.180.0' },
  imports: {
    three: 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js',
    'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/',
  },
  license: { name: 'Example' },
  provenance: { title: 'Example asset' },
});

const result = await session.run([
  ['width', 2],
  ['height', 1],
]);

console.log(result.glb.byteLength, result.stats, result.outputSha256);
await session.dispose();
await client.dispose();
```

`imports` is required for `javascript-esm` generators. It is the authoritative,
generator-owned import map; every value must be an absolute HTTPS URL. No
specific keys are required: define every bare specifier the generator imports,
including `three` and any addons it uses. A missing specifier fails at module
load with the stable `import` error. The execution realm loads the declared
modules directly from the CDN. There is no local fallback.

Source acquisition, the import map and user consent stay with the embedder. The
SDK does not fetch source or CDN modules.

## API

- `client.connect()` — load the host iframe and complete the handshake; `client.info` exposes host version, runtimes, limits and features after it succeeds.
- `client.createSession(generator, { idleTimeoutMs? })` — verify and store a generator; returns a `TenonSession`.
- `session.run(values)` — run with scalar pairs. If a run is active, later calls replace the pending values; all pending callers receive the latest run's result.
- `session.cancel()` — cancel the active run.
- `session.dispose()` — dispose the session and release its realm.
- `client.dispose()` — dispose all sessions, close the port and remove the iframe.
- `TenonError` — typed `code`, `retryable`, `requestId`, `runId`, `sessionId`.
- `importOrigins(imports)` — unique HTTPS origins from the import map, for consent display.

Consent metadata is available on the session: `sourceSha256`, `runtime`, `license`, `provenance` and `warnings`.

## Web Component

```ts
import { defineTenonGenerator } from '@tenon/sdk/web-component';

defineTenonGenerator();
```

```html
<tenon-generator src="https://generator.example/v1/embed.html"></tenon-generator>
```

The element exposes `createSession`, `run`, `cancel` and `dispose`. It owns one session and client; removing it from the DOM disposes both.

## Embedder CSP

The embedder must allow the host origin in `frame-src`, for example:

```text
Content-Security-Policy: frame-src https://generator.example;
```

The SDK creates the iframe with `sandbox="allow-scripts"` and never adds `allow-same-origin`. The host also self-sandboxes with its own CSP.

## Debug

`debug: true` keeps the host iframe visible. `onDebug` receives protocol events with type, request ID, run ID and session ID only; source text and values are never included.
