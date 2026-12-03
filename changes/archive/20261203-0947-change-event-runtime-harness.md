# Change: event runtime harness
Status: synced
Created: 2026-12-03

## 1. Proposal

M3's authoring half is already in place: schema bundles declare events and typed payloads, and
scenes promote direct-child events with validation. The runtime half is missing: the editor
cannot bind a promoted event by name, emit it, or observe a reaction. The M3 demo (an internal
train button emits an event; the level binds it and opens a door) cannot be exercised.

Add the smallest in-editor runtime harness that proves the event contract without implementing
the engine runtime or adding behavior data to authoring documents.

## 2. Goals & Non-Goals

- Goals: list host-visible events; bind them by name to debug reactions; emit payload-less and
  typed-payload events; log events, payloads, and results; show a transient reaction in the
  viewport; keep authoring documents and dirty state untouched; demonstrate it in the example
  workspace.
- Non-goals: engine runtime execution; persistent bindings; scripting; build output; event
  propagation between entities; animation or timelines; new schema event features.

## 3. Added / Changed / Removed Requirements

### Added

- `EVENT-BIND` — The scene editor shall expose host-visible events and let the user bind a
  promoted event by name to a debug reaction. Fit: binding `train_1.onButtonPressed` and
  emitting it runs the bound reaction.
- `EVENT-PAYLOAD` — The harness shall emit payload-less and typed-payload events, validate the
  payload against the event declaration, and include the payload in the result. Fit: emitting
  `onButtonHeld` with `seconds: 0.75` succeeds; a string `seconds` is rejected.
- `EVENT-HARNESS-STATE` — Runtime bindings, logs, and transform overrides shall be editor-local
  and shall not appear in the saved scene or make it dirty. Fit: after emitting an event, Save
  still writes the original scene and dirty stays false.
- `EVENT-LOG` — The harness shall log each emitted event, its payload, and the matched binding
  results. Fit: the log shows the event name, `seconds: 0.75`, and the door rotation result.
- `EVENT-PREVIEW` — A bound rotation reaction shall preview through a transient transform
  override in the viewport without editing the entity transform. Fit: the door swings open in
  the viewport, while its saved transform is unchanged.

## 4. Architecture Changes

- Core: add a pure `runtime-harness` module that derives bindable events, payload defaults and
  validation, and applies bindings to transient transform overrides and a log entry.
- Scene editor frame: own the in-memory bindings, event log, and transform overrides; render a
  runtime drawer; reset them without touching document history.
- Scene viewport: accept an optional map of runtime transform overrides and apply it while
  rendering entities.
- Examples: add an internal button and event promotions to the train scene, plus a hinged door
  and harness demo to the level.
- Decision: bindings are editor-local, never authoring data — why: TD-09 assigns binding to the
  host/engine and TD-19 excludes behavior authoring; alternatives: a scene `bindings` section
  (rejected: makes Tenon author behavior) or an engine runtime (out of M3 scope).
- Decision: a reaction is a transient transform overlay — why: a runtime state change must not
  mutate authoring data or history; alternative: set document props (rejected: dirties the
  document and conflates preview with authoring).

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| The harness is mistaken for the engine runtime | Document it as a debug contract harness in TD-33 and the example README; no build or runtime claim |
| Runtime overrides become stale after an edit | Clear overrides on reset and document reload; keep them out of history and saves |
| Event names collide across entities | Key bindings by entity ID plus event name, never by event name alone |
| Payload validation drifts from schema rules | Reuse `SchemaField` types and enum lookup; keep the harness validator narrow and tested |
| The example workspace stops demonstrating M2 cleanly | Additive entities/promotions only; keep the M2 slot attachment and checks passing |

## 6. Acceptance Criteria & Validation

- [x] AC1 `EVENT-BIND`: bind a promoted scene-instance event and emit it; the bound reaction
  runs — validate: `npm test -- --run plugin/src/scene/runtime-harness.test.ts` and the frame test.
- [x] AC2 `EVENT-PAYLOAD`: payload-less and typed-payload events emit; invalid payloads are
  rejected — validate: core harness payload tests.
- [x] AC3 `EVENT-HARNESS-STATE`: emitting does not change the saved scene or dirty state —
  validate: frame test asserts saved text and dirty.
- [x] AC4 `EVENT-LOG`: the log records event, payload, and results — validate: frame test reads
  the log tab.
- [x] AC5 `EVENT-PREVIEW`: a bound rotation appears in viewport props while the saved transform
  stays unchanged — validate: frame test with a stub viewport.
- [x] AC6: the example workspace validates and contains the internal button, promotions, and
  door — validate: `npm test -- --run plugin/src/core/example-workspace.test.ts`.
- [x] AC7: full checks pass — validate: `npm test`, `npm run typecheck`, `npm run build`.

## 7. Questions & Decisions

- [x] Q1: Persist bindings in the scene document? → No; bindings are host/engine-owned and the
  harness is debug-only. Why: TD-09, TD-19.
- [x] Q2: Apply reactions by editing the document? → No; use a transient transform overlay.
  Why: runtime state must not dirty authoring data.
- [x] Q3: Where does the harness live? → The scene editor frame, not a companion panel. Why:
  it is transient runtime state and already owns the document and viewport.
- [x] Q4: Scope approval? → The user asked to implement the next roadmap change (M3 events);
  the M3 scope is the approved roadmap scope.

## 8. Implementation Plan

- [x] T1 Add the pure runtime harness core: bindable events, payload defaults/validation,
  rotation bindings, and log entries. Files: `plugin/src/scene/runtime-harness.ts`,
  `plugin/src/scene/runtime-harness.test.ts` — verify: `npm test -- --run
  plugin/src/scene/runtime-harness.test.ts`.
- [x] T2 Add optional runtime transform overrides to the viewport. Files:
  `plugin/src/scene/Viewport.tsx` — verify: typecheck and frame test.
- [x] T3 Add the runtime drawer and editor state: event list, binding form, log, reset; pass
  overrides to the viewport. Files: `plugin/src/scene/RuntimeHarness.tsx`,
  `plugin/src/scene/SceneEditor.tsx`, `plugin/src/scene/scene.css` — verify:
  `plugin/src/scene/SceneEditor.test.tsx`.
- [x] T4 Update the example workspace and docs: internal button, promotions, door, harness
  demo, TD-33. Files: `examples/m2-workspace/`, `plugin/src/core/example-workspace.test.ts`,
  `docs/technical-decisions.md`, `docs/editor-concept.md`, `README.md` — verify:
  `npm test -- --run plugin/src/core/example-workspace.test.ts`.
- [x] T5 Run all acceptance checks and record evidence. Verify: `npm test`,
  `npm run typecheck`, `npm run build`.

## 9. Verification evidence

- `npm test` — 19 test files, 155 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite 8.3.8 transformed 629 modules and emitted `plugin/dist`.
- Focused tests: `runtime-harness.test.ts` (5), `SceneEditor.test.tsx` (11), and
  `example-workspace.test.ts` (4) passed.
