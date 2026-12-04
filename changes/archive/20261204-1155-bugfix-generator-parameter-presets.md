# Bugfix: generator parameter presets
Status: synced
Created: 2026-12-04

## 1. Symptom
- Observed: selecting a generator enum value that matches a key in
  `parameters.presets` only changes the select control. Every other control keeps its stale
  explicit value, so the full value map sent to the host overrides the preset the generator
  applies internally. A three.js generator with `colorway`, `body`, and `cover` parameters
  keeps the baked `fleet-blue` colours when `slate-depot` or `hi-vis-yellow` is selected.
- Expected: selecting a preset key applies that preset's valid partial values to the form,
  preserves parameters the preset does not mention, and lets later individual edits stick.
  Reset restores the baked `parameters.values`, not the last preset. Source: user bug report,
  2026-12-04; new requirements `GEN-PARAMETER-PRESETS` and `GEN-PARAMETER-RESET`.
- Reproduce: open a scene with an entity whose generator GLB declares
  `parameters.presets`; open the Generators drawer, select a preset-matching enum value, and
  observe that the colour controls and the generated output do not change.

## 2. Root Cause
`parseGeneratorPayload` already parses and validates `parameters.presets`
(`plugin/src/core/generator.ts:45`, `:510`), but the Generators drawer ignores them. Its
enum `onChange` builds the next map from the current values plus only the changed key
(`plugin/src/scene/GeneratorDrawer.tsx:209`), and `setGeneratorValues` stores that complete
map in the scene (`plugin/src/scene/SceneEditor.tsx:195`). The explicit stale colours are
therefore sent to the host and override the generator's own preset overlay.

There is also no reset action in the drawer, so a node cannot return to
`parameters.values` after preset or manual edits.

Evidence: `plugin/src/scene/GeneratorDrawer.tsx:204-213`;
`plugin/src/core/generator.ts:509-520`; failing proof test below.
Same cause elsewhere: no other consumer applies preset values.

## 3. Proof
- Test: `plugin/src/scene/GeneratorDrawer.test.tsx` › `applies a preset when an enum value
  matches a preset key` — run: `cd plugin && npx vitest run src/scene/GeneratorDrawer.test.tsx`
- Failure before fix:

```text
AssertionError: expected { radius: 6, segments: 96, …(4) } to match object { style: 'b', radius: 8, …(4) }
  "radius": 6 (expected 8)
  "tint": "#c8b89e" (expected "#112233")
```

- [x] Confirmed red for the stated root cause

## 4. Fix Plan
- [x] T1 Add a core helper that merges a named preset over current values, applies only
  entries that pass the existing type, enum, bound, step, and colour checks, and preserves
  unmentioned keys. Cover parsing and validation in `generator.test.ts`.
  Files: `plugin/src/core/generator.ts`, `plugin/src/core/generator.test.ts`,
  `plugin/src/core/generator.fixtures.ts` — verify:
  `cd plugin && npx vitest run src/core/generator.test.ts`.
- [x] T2 Apply the helper only when an enum control changes to a preset key; individual
  colour edits continue to merge a single key and never reapply a preset.
  Files: `plugin/src/scene/GeneratorDrawer.tsx`, `plugin/src/scene/GeneratorDrawer.test.tsx`
  — verify: `cd plugin && npx vitest run src/scene/GeneratorDrawer.test.tsx`.
- [x] T3 Add a Reset action per generator node that removes the node's scene override and
  restores the baked `parameters.values`; keep Reset disabled when no override exists.
  Files: `plugin/src/scene/GeneratorDrawer.tsx`, `plugin/src/scene/SceneEditor.tsx`,
  `plugin/src/scene/SceneEditor.test.tsx` — verify:
  `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] T4 Run the full ship gate and document the preset behaviour.
  Files: `docs/technical-decisions.md`, `docs/editor-concept.md`,
  `plugin/src/scene/GeneratorDrawer.test.tsx` — verify: `npm test`, `npm run typecheck`,
  `npm run build`.

## 5. Spec Impact
- Added: `GEN-PARAMETER-PRESETS` — When an enum parameter changes to a value matching a
  `parameters.presets` key, the system shall apply that preset's valid partial values over
  the current value map, preserve unmentioned keys, and shall not reapply the preset after
  later individual edits. Why: presets are coupled colour sets and stale explicit values
  override them. Fit: selecting each preset key updates its declared controls; a later colour
  edit persists without resetting the other preset values.
- Added: `GEN-PARAMETER-RESET` — The system shall offer a per-node reset that restores the
  baked `parameters.values`, not the last applied preset. Why: the baked payload is the
  asset's reference state and must remain recoverable. Fit: after applying a preset or
  editing any control, reset shows and saves the baked values and clears the node override.
- Architecture: the scene editor's generator drawer applies validated presets to the local
  form map and writes the resulting full scene values; the core parser remains the single
  validator for preset data. No host, protocol, generator, or generator-source change.

## 6. Risks & Regressions
| Risk | Mitigation |
|---|---|
| A preset key collides with an enum value that is not a paint preset | Apply only on enum changes and only when the key exists in `parameters.presets` |
| Invalid preset entries corrupt the scene values | Reuse the existing scalar/type/enum/bound/colour validator and keep current values for rejected entries; parser reports load issues |
| Applying a preset on every render causes loops or overwrites manual edits | Apply only inside the enum change handler; all other controls merge one key |
| Reset removes an unrelated node entry | Match by asset node name first and index second, consistent with scene value resolution |

## 7. Acceptance & Validation
- [x] AC1 `GEN-PARAMETER-PRESETS`: proof test passes and a preset applies only its partial
  values while preserving other keys — validate: `cd plugin && npx vitest run src/scene/GeneratorDrawer.test.tsx`.
- [x] AC2 `GEN-PARAMETER-PRESETS`: a colour edit after a preset keeps the manual colour and
  the remaining preset values — validate: GeneratorDrawer test.
- [x] AC3 `GEN-PARAMETER-RESET`: reset restores the baked values and removes the scene
  override — validate: `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] AC4: invalid preset values are rejected during parsing and application.
- [x] AC5: no regressions — validate: `npm test`, `npm run typecheck`, `npm run build`.
- [x] AC6: no live-asset reproduction required; the user withdrew the expiring share link on
  2026-12-04, so validation uses fixtures with the same schema, values, and preset shape.

## 8. Questions & Decisions
- [x] Q1: Should preset application change the host, protocol, or generator source? → No; the
  fix is consumer-side only. why: user requirement and existing host ABI already accept a
  complete value map.
- [x] Q2: What does Reset restore? → `parameters.values` from the GLB. why: user requirement;
  the scene override is removed so the baked state is the fallback.
