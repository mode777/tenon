# Feature: Events

Events are declared by definitions, promoted by scenes, and bound by name in the editor's
runtime harness; the engine runtime remains outside the plugin.

## Requirements

- `EVENT-BIND` — Host-visible events can be bound by name.
  When a scene or level editor is active, the system shall list the document's host-visible
  events and let the user bind any of them by name to an editor-local debug reaction.
  Why: the event contract must be exercisable before the engine runtime exists.
  Fit: binding `train_1.onButtonPressed` and emitting it runs the bound reaction.
  Evidence: `plugin/src/scene/runtime-harness.ts` (`bindableEvents`, `applyRuntimeEvent`),
  `plugin/src/scene/RuntimeHarness.tsx`, TD-33.

- `EVENT-PAYLOAD` — Payloads are optional and typed.
  The system shall emit an event with no payload or with a typed payload that validates
  against the event declaration, and shall reject an invalid payload before emission.
  Why: payload typing is part of the schema contract and must be proven end to end.
  Fit: emitting `onButtonHeld` with `seconds: 0.75` succeeds; a string `seconds` is rejected.
  Evidence: `plugin/src/scene/runtime-harness.ts` (`defaultPayload`, `validatePayload`),
  `plugin/src/scene/RuntimeHarness.tsx`, TD-09.

- `EVENT-HARNESS-STATE` — Runtime state is editor-local.
  The system shall keep runtime bindings, event logs, and transform overrides in editor-local
  state and shall not include them in the saved document or undo history.
  Why: TD-09 assigns binding to the host/engine and TD-19 keeps behavior authoring out of
  Tenon; a debug harness must not dirty authoring data.
  Fit: after emitting an event, Save writes the original scene and dirty stays false.
  Evidence: `plugin/src/scene/SceneEditor.tsx`, `plugin/src/scene/runtime-harness.ts`, TD-33.

- `EVENT-LOG` — Emitted events are inspectable.
  When an event is emitted, the system shall append an entry containing the event identity,
  payload, and matched binding results.
  Why: designers need to see which bindings ran and what payload arrived.
  Fit: the Event log shows the event name, `seconds: 0.75`, and the door rotation result.
  Evidence: `plugin/src/scene/RuntimeHarness.tsx`, `plugin/src/scene/runtime-harness.ts`,
  TD-33.

- `EVENT-PREVIEW` — Reactions preview without editing.
  When a bound rotation reaction runs, the system shall render the target entity with a
  transient transform override without changing its authoring transform.
  Why: a runtime reaction must be visible while authoring data stays untouched.
  Fit: the door swings open in the viewport; the saved entity transform has no rotation.
  Evidence: `plugin/src/scene/Viewport.tsx` (`runtimeTransforms`),
  `plugin/src/scene/SceneEditor.tsx`, TD-33.

## Sources

- `plugin/src/scene/runtime-harness.ts`
- `plugin/src/scene/RuntimeHarness.tsx`
- `plugin/src/scene/Viewport.tsx`
- `plugin/src/scene/SceneEditor.tsx`
- `docs/technical-decisions.md` TD-09, TD-19, TD-33
- `examples/m2-workspace/`
