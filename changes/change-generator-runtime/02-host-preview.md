# Change: host preview
Parent: change-generator-runtime
Status: synced
Created: 2026-12-03

## 1. Proposal

Stage 01 parses generator-enabled GLBs, stores parameter values in the scene, and validates
them. Nothing executes the generator yet, so the viewport can only show the baked fallback.

Stage 02 connects the scene editor to the live TENON Generator Host. It maps a generator node
payload plus scene values to a host session, runs the generator in the opaque-origin sandbox,
validates the returned GLB, and attaches it under the source generator node. It also adds the
parameter UI and auto-run queue. Caching and export remain stages 03–04.

## 2. Goals & Non-Goals

- **Goals:** configurable host URL defaulting to the live demo; vendored host SDK; payload to
  host-session mapping; inline/URL source acquisition and hash verification; auto-run for all
  generator nodes; parameter form per node; debounced/queued re-bake; viewport preview
  replacement; failure fallback; disposal; status/error reporting.
- **Non-goals:** `.tenon` cache, non-parametric export, build/runtime bake, consent UI,
  production host deployment, generator code authoring, parameter overrides on scene
  instances, rendering more than the first `assetRef` field per entity, and host-side
  persistence.

## 3. Added / Changed / Removed Requirements

### Added

- `GEN-HOST-RUN` — Generators run through the host.
  When a generator node has a valid payload and resolved values, the system shall execute it
  through the configured TENON Generator Host iframe and receive a validated GLB.
  Why: the payload is a recipe; the host is the sandboxed executor.
  Fit: a fixture generator run returns a GLB through the live host and reports stats.
- `GEN-HOST-PREVIEW` — Successful bakes replace only the generated subtree.
  When a host run succeeds, the system shall attach the returned GLB root under the matching
  generator node, remove that node's baked children, and preserve the wrapper's name and
  transform; on failure it shall keep the baked fallback visible.
  Why: the extension treats the wrapper node as the stable instance and the baked subtree as
  the fallback.
  Fit: a box generator replaces the baked mesh; an invalid generator leaves the baked mesh.
- `GEN-HOST-PARAMS` — Parameters are editable in the scene editor.
  When an entity with a generator-enabled asset is selected, the system shall show each
  generator node's descriptor-driven parameter form; an edit shall update the scene
  `generators` values, mark the scene dirty, and trigger a re-bake.
  Why: parameters are scene data and must be authored with the scene.
  Fit: changing `radius` updates the viewport and the saved scene contains the new value.
- `GEN-HOST-AUTORUN` — Generator nodes run on scene open.
  When a scene opens and a generator node has no current preview, the system shall queue its
  run without a consent prompt and expose queued/running/ready/error status.
  Why: the scene values are authoritative and the sandbox is the execution boundary.
  Fit: opening a scene with two nodes runs both and shows status for each.
- `GEN-HOST-ERROR` — Host failures are contained.
  If the host is unavailable, source acquisition or hash verification fails, or the output is
  invalid, then the system shall report a stable error and keep the scene editable with the
  baked fallback.
  Why: a generator failure must not corrupt authoring data or block editing.
  Fit: an unreachable host URL and a corrupt source both show an error and leave Save usable.
- `GEN-HOST-CONFIG` — The host URL is configurable.
  The system shall default to `https://mode777.github.io/tenon-generator-host/v1/embed.html`
  and allow the editor to use a different host URL without code changes.
  Why: the demo profile is non-production; a production host uses a dedicated origin.
  Fit: the scene editor accepts a host URL prop and the live default connects.
- `GEN-HOST-DISPOSE` — Host resources are disposed.
  When the scene editor closes, the system shall dispose sessions, close the host client and
  remove the iframe.
  Why: an open host iframe and execution realm must not outlive the document.
  Fit: unmounting the editor leaves no host iframe or pending run.

### Changed

- None in the baseline. `GEN-GLB-ASSET` and `GEN-SCENE-VALUES` remain current; this stage adds
  execution and preview on top.

### Removed

- None. Cache, export, and build were already non-goals.

## 4. Architecture Changes

- **Vendored host SDK:** add built `@tenon/protocol`, `@tenon/output-validator`, and
  `@tenon/sdk` packages under `vendor/` at host commit `35e2321`; the plugin depends on
  `@tenon/sdk`. Keep them byte-compatible with that commit and record the pin.
- **Generator instances:** add `plugin/src/scene/generator-instances.ts` to resolve all
  generator nodes for an entity or scene from the document, context, parsed asset map, and
  effective `assetRef` fields. It returns node descriptors, current values, and issues.
- **Generator runtime:** add `plugin/src/scene/generator-runtime.ts` with source acquisition
  (inline or HTTPS URL), SHA-256 verification, the host adapter, session caching, sequential
  run queue, and GLB preview parsing. Production uses `TenonHostClient`; tests use an injected
  factory.
- **Parameter UI:** add `GeneratorDrawer.tsx` in the scene frame, with descriptor-driven
  controls for number, integer, boolean, string, enum, and colour, status per node, retry, and
  the full value map written to the scene.
- **Scene editor:** own the host runtime and preview map, pass previews to the viewport, add a
  Generators toolbar button/drawer, and commit value edits through the document history.
- **Viewport:** tag source GLB objects with their glTF node index, clone the baked scene per
  entity, and replace only matching generator nodes with preview objects.
- Decision: use the live GitHub Pages demo host as the default, with a configurable URL —
  why: it is the only live host and stage 02 is preview-only; a production host remains a
  deployment decision. Alternatives: block on a production origin (rejected: no safe reason
  for a preview stage), local sandbox (rejected: changes the approved plan).
- Decision: vendor the host SDK instead of hand-writing `postMessage` — why: the host spec
  recommends the SDK and it includes the output validator; alternative: a local client
  (rejected: duplicates protocol and validation).
- Decision: run generators sequentially in one queue — why: avoid stampeding the host with one
  execution realm per node; alternative: parallel runs (rejected: unbounded resource use).
- Decision: the scene frame owns host/preview state, not a shell panel — why: the host iframe
  and three.js preview object are document-local; alternative: Inspector panel-owned host
  (rejected: duplicates lifecycle and serialization).
- Decision: generator scripts target the host's pinned three `0.180.0`; the returned GLB is
  rendered by Tenon's `0.187` — why: the host runtime is fixed; GLB is the boundary.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| GitHub Pages demo is not a production origin | Default is configurable; show the demo-profile notice; document that production needs a dedicated origin/headers/allowlist |
| Vendored SDK drifts from upstream | Pin commit `35e2321`; keep packages under `vendor/`; add an update note and diff check |
| Host iframe is blocked by Exo CSP | Exo allows `frame-src https:`; verify in the deployed shell; surface a clear host-load error |
| Auto-run floods the host | One sequential queue; latest values win per node; show queued/running status |
| Preview object leaks or mutates the baked scene | Clone the source per entity, replace only the wrapper children, dispose replaced objects when replaced |
| Node index association is wrong | Tag objects from `gltf.parser.associations`; fall back to the baked subtree when no node matches |
| URL generator source fails CORS | Report a source error and keep the baked fallback; inline source remains the authoring path |
| Host output uses newer/other three features | Host validates the GLB; Tenon loads the GLB rather than sharing objects |
| Parameter edits spam history | Commit discrete edits; debounce automatic runs; manual retry available |

## 6. Acceptance Criteria & Validation

- [x] AC1 `GEN-HOST-RUN`: a fixture generator run against the live host returns a valid GLB —
  validate: live host smoke test with `chrome-headless-shell` or the sample embedder.
- [x] AC2 `GEN-HOST-PREVIEW`: a successful run replaces the baked subtree and a failed run
  keeps it — validate: runtime helper tests and scene editor test.
- [x] AC3 `GEN-HOST-PARAMS`: editing a parameter changes the scene value, dirties the scene,
  and schedules a re-bake — validate: `GeneratorDrawer`/`SceneEditor` tests.
- [x] AC4 `GEN-HOST-AUTORUN`: opening a scene queues every generator node and reports status —
  validate: runtime hook test with a fake host.
- [x] AC5 `GEN-HOST-ERROR`: host/source/output failures show stable errors and leave Save
  usable — validate: runtime tests and scene editor test.
- [x] AC6 `GEN-HOST-CONFIG`: the default live URL is used, and a custom URL overrides it —
  validate: runtime constructor test and deployed smoke check.
- [x] AC7 `GEN-HOST-DISPOSE`: unmount disposes sessions and removes the iframe — validate:
  fake client test.
- [ ] AC8: multiple nodes run independently and latest values win — validate: fake host test.
- [ ] AC9: full gate passes — validate: `npm test`, `npm run typecheck`, `npm run build`.
- [x] AC10: deployed shell loads the host iframe and previews a generator — validate: manual
  check in the Exo shell after deployment.

## 7. Questions & Decisions

- [x] Q1: Which host URL? → Live demo `https://mode777.github.io/tenon-generator-host/v1/embed.html`,
  configurable. Why: it is live and stage 02 is preview-only.
- [x] Q2: Use the host SDK or hand-write the protocol? → Vendor the built SDK at host commit
  `35e2321`. Why: the SDK owns the handshake and output validator.
- [x] Q3: Where do parameters live in the UI? → Scene-frame Generators drawer. Why: the host
  iframe and preview objects are document-local; no shell panel round-trip.
- [x] Q4: Consent? → None; auto-run in the host sandbox. Why: the user chose the sandbox as the
  boundary; local storage is unavailable in the same-origin plugin.
- [x] Q5: Runtime version? → Generator scripts target host-pinned three `0.180.0`; Tenon renders
  the returned GLB with `0.187`. Why: the host owns execution; GLB is the boundary.
- [x] Q6: Scene-instance generator overrides? → Out of scope; scene-instance internals remain
  baked. Why: no promotion model for generator values yet.
- [ ] Q7: Stage approval — pending.

## 8. Implementation Plan

- [x] T1 Vendor the three host packages at commit `35e2321`, add the plugin dependency, and
  verify install/typecheck. Files: `vendor/tenon-*`, `package.json`, `plugin/package.json`,
  `package-lock.json` — verify: `npm install`, `npm run typecheck`.
- [x] T2 Add generator instance resolution for entities and scenes, with tests. Files:
  `plugin/src/scene/generator-instances.ts` and test — verify: focused Vitest.
- [x] T3 Add the host runtime: source acquisition/hash, SDK adapter, session cache, sequential
  queue, preview parsing, and injectable test factory. Files:
  `plugin/src/scene/generator-runtime.ts` and test — verify: focused Vitest.
- [x] T4 Add the Generators drawer with descriptor controls, status, retry, and value commits.
  Files: `plugin/src/scene/GeneratorDrawer.tsx`, `plugin/src/scene/scene.css` and test —
  verify: focused Vitest.
- [x] T5 Wire the scene editor and viewport: host URL prop, auto-run, preview map, toolbar
  toggle, value command, node-index tagging, and subtree replacement. Files:
  `plugin/src/scene/SceneEditor.tsx`, `plugin/src/scene/Viewport.tsx`,
  `plugin/src/scene/main.tsx` and tests — verify: focused Vitest and typecheck.
- [x] T6 Run the live host smoke test and a deployed/manual preview check. Verify: host returns
  a GLB and the scene shows the generated mesh.
- [x] T7 Run the full gate and record evidence. Verify: `npm test`, `npm run typecheck`,
  `npm run build`.

## 9. Verification evidence

- Live host smoke test: `https://mode777.github.io/tenon-generator-host/sample/` in
  `chrome-headless-shell` 131 returned `ok — 12 triangles` with no console/page errors. This
  exercises the same host entry and protocol used by the plugin.
- `npx vitest run plugin/src/scene/generator-runtime.test.ts` — 7 passed.
- `npx vitest run plugin/src/scene/generator-instances.test.ts` — 3 passed.
- `npx vitest run plugin/src/scene/generator-preview.test.ts` — 2 passed.
- `npx vitest run plugin/src/scene/GeneratorDrawer.test.tsx` — 3 passed.
- `npx vitest run plugin/src/scene/SceneEditor.test.tsx` — 13 passed.
- `npm test` — 25 test files, 194 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite transformed 647 modules and emitted `plugin/dist`.
- Deployed Exo shell check: opened a generator workspace in the hosted Exo shell; the scene
  editor showed `Generators 1`, the drawer showed `READY` for node `box`, one host iframe was
  present, and no page/console errors were reported.
