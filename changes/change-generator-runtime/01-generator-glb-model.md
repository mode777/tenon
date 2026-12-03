# Change: generator GLB model
Parent: change-generator-runtime
Status: synced
Created: 2026-12-03

## 1. Proposal

Tenon has no generator implementation today. Its design-only model stores generator
definitions in `generators/<name>/generator.json`, puts a generator reference in entity
`props`, and plans a separate generator editor. That model cannot represent a GLB that already
contains a generator payload, parameter schema, source, and baked subtree.

This stage adds the data foundation: a pure parser for GLBs carrying the `TENON_generator`
extension, a scene envelope for per-entity/per-node parameter values, validation, and a
deterministic fixture. It does not execute generators, call the host, or write a cache. Those
arrive in later stages.

## 2. Goals & Non-Goals

- **Goals:** parse and validate the GLB container and `TENON_generator` payload; expose
  generator nodes, parameter descriptors, defaults, and baked fallback; add the scene
  `generators` envelope; validate scene entries against the referenced GLB; load referenced
  GLBs in the scene and project editors; add a fixture.
- **Non-goals:** executing generator source, calling the iframe host, parameter editing UI,
  viewport preview replacement, `.tenon` cache, export, build/runtime bake, and replacing the
  design docs. Those are stages 02–04.

## 3. Added / Changed / Removed Requirements

### Added

- `GEN-GLB-ASSET` — When a scene entity's effective `assetRef` field points to a GLB carrying
  `TENON_generator`, the editor shall treat that GLB as the generative asset definition and
  shall not require a `generators/` directory or a separate generator definition document.
  Why: the GLB payload is the only generative format and assets are placed through `assetRef`.
  Fit: a fixture scene validates and renders without any `generators/**` file.
- `GEN-PAYLOAD` — When the editor reads a referenced GLB, it shall parse the GLB container,
  JSON chunk, `extensionsUsed`/`extensionsRequired`, and every
  `nodes[].extensions.TENON_generator` payload, and it shall report a validation issue instead
  of throwing for malformed containers, unsupported payload versions/formats, or unsupported
  ABI kinds. Why: the payload is the only definition source and malformed files must not break
  the editor. Fit: valid one-node and multi-node fixtures parse; truncated, missing,
  wrong-version, and `extensionsRequired` cases produce stable issues.
- `GEN-PARAMETER-SCHEMA` — The editor shall validate parameter descriptors for `number`,
  `integer`, `boolean`, `string`, and `format: color`, including defaults, enums, bounds, and
  `multipleOf`, and shall resolve the effective value map for a node. Why: values must be safe
  to pass to the host in stage 02. Fit: each supported type and an invalid default, value,
  enum, and bound case has a test.
- `GEN-SCENE-VALUES` — A scene entity shall carry an optional `generators` envelope keyed by
  its effective `assetRef` field names; each entry shall contain a node list with `node`,
  optional `name`, and a full value map, and those values shall take precedence over the GLB
  payload values. Why: the scene is authoritative for values and must regenerate assets
  without the cache. Fit: save/reload round-trips the envelope; a scene value overrides the
  GLB value; an omitted entry falls back to the GLB values with a warning.
- `GEN-MULTI-NODE` — When a GLB contains multiple `TENON_generator` nodes, the editor shall
  match scene entries by node name first and index second, and shall reject duplicate scene
  entries, unknown nodes, and duplicate generator-node names. Why: the extension allows
  multiple generators per asset. Fit: a two-node fixture lists both; name/index matching and
  duplicate/unknown cases have tests.
- `GEN-VALIDATION` — When a scene contains generator entries, the editor shall report errors
  for a key that is not an effective `assetRef` field, a missing or non-generator asset, an
  entity with `scene` and `generators`, and invalid values, and shall report a warning when a
  generator node has no scene entry. Why: validation must catch broken references without
  blocking Save. Fit: each case produces a stable issue code in the scene and project
  validation tests.
- `GEN-FALLBACK` — When no generator execution or cache exists, the editor shall continue to
  render the GLB's baked subtree. Why: the extension is optional and the baked mesh is the
  fallback. Fit: the fixture GLB loads through `GLTFLoader`; stage 01 never invokes a host.

### Changed

- None. Baseline generator behaviour was design-only and is not a current requirement. The
  design-document replacement is tracked in stage 04 and merged by `nsx-sync`.

### Removed

- The design-only `generators/<name>/generator.json` definition format, the separate generator
  editor, the entity `generator`/`params`/`seed` props, and a separate seed field are
  superseded by `GEN-GLB-ASSET` and `GEN-SCENE-VALUES`. Reason: the user chose the GLB payload
  as the single generative format and the scene as the value source. No implemented code is
  removed; only the design model is replaced.

## 4. Architecture Changes

- **Core generator module:** add `plugin/src/core/generator.ts`, a pure GLB container reader,
  `TENON_generator` payload parser, parameter validator, node extractor, and scene-instance
  matcher. It has no SDK, DOM, three.js, or network dependency.
- **Scene model:** add `SceneGeneratorNode` and `SceneGeneratorAsset` types and an optional
  `generators?: Record<string, SceneGeneratorAsset>` envelope to `SceneEntity`. Add
  `validateGeneratorInstances` to `validateScene`, and extend `SceneValidationContext` with
  parsed generator assets keyed by normalized asset path.
- **Workspace/editor loading:** add shared `referencedAssetPaths` and
  `loadGeneratorAssets` helpers. The scene editor and project editor read referenced `.glb`
  bytes asynchronously, parse them, and pass the parsed map into validation. Late results are
  ignored after a document/workspace refresh.
- **Project analysis:** `analyzeProject` accepts an optional parsed-generator map and validates
  scenes with it; the project editor loads referenced assets the same way as the scene editor.
- **Viewport:** unchanged. `GLTFLoader` still renders the baked subtree; no generator execution
  or cache lookup is added.
- **Fixture:** add a deterministic test GLB builder that writes a valid container, a minimal
  triangle, and a `TENON_generator` payload. Tests use a one-node and a two-node fixture.
- Decision: parse the GLB in core with a minimal reader, not through `GLTFLoader` — why: pure
  tests and validation before rendering; alternatives: `GLTFLoader.parser.json` (rejected:
  couples validation to three and asset load order) and `@gltf-transform` (rejected: new
  dependency for a small read-only parse).
- Decision: the scene stores full resolved values; the GLB payload values are defaults — why:
  reproducibility when the GLB defaults change; alternative: sparse overrides (rejected:
  silently changes the generated asset).
- Decision: node identity is name-first with index fallback; duplicate names are an error —
  why: node order can change; alternative: index-only (rejected: fragile) or name-only
  (rejected: unnamed nodes).
- Decision: a missing scene entry is a warning and falls back to the GLB values — why: existing
  baked assets stay usable; the first edit materializes the full map.
- Decision: generator parameters follow the extension schema, not Tenon schema field types —
  why: the GLB payload is the single format; a seed is a normal integer parameter.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Malformed or hostile GLB crashes validation | Read only the container/JSON chunk, bound sizes and JSON depth, never execute payload code, return issues instead of throwing |
| Async asset reads race with document/workspace changes | Key loads by path and focus generation; ignore late results; reload on workspace refresh |
| Project validation reads too many assets | Read only `.glb` paths referenced by scene `assetRef` values or generator entries; report read/parse failures as issues |
| Scene envelope is dropped by serialization | Keep `[key: string]: unknown` index signatures; round-trip tests assert the exact envelope |
| Multi-node identity is ambiguous | Require unique generator-node names; match name first, index fallback; reject duplicate scene entries |
| A referenced generator asset is missing or not generator-enabled | Surface a stable error and keep the rest of the scene editable; Save remains allowed |
| Fixture is opaque binary | Build it with a pure test helper; add a checked-in example only in stage 04 |
| Stage 02 host is not ready | This stage never executes source or depends on the host protocol |

## 6. Acceptance Criteria & Validation

- [x] AC1 `GEN-GLB-ASSET`: a fixture scene references a generator GLB and validates/renders
  without `generators/**` — validate: focused core test and `example-workspace.test.ts`.
- [x] AC2 `GEN-PAYLOAD`: valid one-node and two-node payloads parse; malformed container,
  missing JSON, wrong version, unsupported format/ABI, and `extensionsRequired` produce issues
  — validate: `npx vitest run plugin/src/core/generator.test.ts`.
- [x] AC3 `GEN-PARAMETER-SCHEMA`: number, integer, boolean, string, and colour descriptors and
  invalid defaults/values/enums/bounds are covered — validate: generator tests.
- [x] AC4 `GEN-SCENE-VALUES`: the envelope round-trips and scene values override GLB defaults;
  an omitted entry warns and falls back — validate: scene tests and editor test.
- [x] AC5 `GEN-MULTI-NODE`: a two-node GLB lists both nodes; name-first/index-fallback matching
  works; duplicate names and unknown/duplicate scene entries fail — validate: generator/scene
  tests.
- [x] AC6 `GEN-VALIDATION`: non-`assetRef` keys, missing/non-generator assets, `scene` plus
  `generators`, invalid values, and unstored nodes produce stable issues — validate: scene and
  project tests.
- [x] AC7 `GEN-FALLBACK`: the fixture's baked subtree loads through `GLTFLoader` and no host or
  cache call is made — validate: fixture loader test and scene editor test.
- [x] AC8: scene and project editors surface generator asset issues from the async loader —
  validate: `SceneEditor.test.tsx`, `ProjectEditor.test.tsx`.
- [x] AC9: full gate passes — validate: `npm test`, `npm run typecheck`, `npm run build`.

## 7. Questions & Decisions

- [x] Q1: What should a missing scene entry for a generator node do? → Warning; use the GLB
  values and materialize the full map on first edit. Why: keep baked assets usable.
- [x] Q2: How are nodes identified? → Name first, index fallback; duplicate names are an error.
  Why: names survive reordering; indices cover unnamed nodes.
- [x] Q3: Does project-wide validation parse GLB payloads in this stage? → Yes, through the
  shared async loader in the project editor; the core stays pure.
- [x] Q4: How is the fixture produced? → A deterministic test GLB builder; the checked-in
  example asset is stage 04.
- [x] Q5: Which parameter types are supported? → The extension's scalar types and colour; a
  seed is a normal integer parameter. No Tenon schema field types.
- [x] Q6: What if a generator node has no baked children? → Warning, not a hard error; the
  viewport shows no generated geometry until stage 02 can run the host.
- [x] Q7: What about unknown optional payload fields? → Preserve/ignore them for forward
  compatibility; reject only unknown required format/ABI/version values.
- [x] Q8: Is there parameter UI in this stage? → No; only validation issues. Parameter editing
  and preview are stage 02.
- [x] Q9: Stage approval — approved on 2026-12-03; scope is core parsing, scene/project
  validation wiring, and the fixture.

## 8. Implementation Plan

- [x] T1 Add the minimal GLB container/JSON chunk reader and payload extraction with stable
  issues. Files: `plugin/src/core/generator.ts`, `plugin/src/core/generator.test.ts` — verify:
  `npx vitest run plugin/src/core/generator.test.ts`.
- [x] T2 Add payload, parameter descriptor/value, node extraction, name/index matching, and
  effective-value resolution. Files: `plugin/src/core/generator.ts` and its test — verify:
  focused generator test.
- [x] T3 Add `SceneGeneratorNode`/`SceneGeneratorAsset`, the `generators` envelope,
  `validateGeneratorInstances`, and the `SceneValidationContext` extension. Files:
  `plugin/src/core/scene.ts`, `plugin/src/core/scene.test.ts` — verify:
  `npx vitest run plugin/src/core/scene.test.ts`.
- [x] T4 Add shared referenced-asset discovery and async loader; wire the scene editor to read
  referenced GLBs, parse them, cancel stale loads, and feed validation. Files:
  `plugin/src/scene/scene-workspace.ts`, `plugin/src/scene/SceneEditor.tsx`,
  `plugin/src/scene/SceneEditor.test.tsx` — verify: focused scene tests and typecheck.
- [x] T5 Extend `analyzeProject` and the project editor to use the parsed generator map and
  surface issues. Files: `plugin/src/core/project.ts`,
  `plugin/src/project-editor/ProjectEditor.tsx` and tests — verify: focused project tests.
- [x] T6 Add the deterministic GLB fixture builder, one-node/two-node fixtures, a
  `GLTFLoader` baked-subtree test, and an envelope round-trip test. Files: test helper plus
  `plugin/src/core/generator.test.ts`, `plugin/src/core/example-workspace.test.ts` — verify:
  focused tests.
- [x] T7 Run the full gate and record evidence. Verify: `npm test`, `npm run typecheck`,
  `npm run build`.

## 9. Verification evidence

- `npx vitest run plugin/src/core/generator.test.ts` — 11 passed.
- `npx vitest run plugin/src/core/generator-assets.test.ts` — 3 passed.
- `npx vitest run plugin/src/core/scene.test.ts` — 29 passed.
- `npx vitest run plugin/src/scene/SceneEditor.test.tsx` — 12 passed.
- `npx vitest run plugin/src/project-editor/ProjectEditor.test.tsx` — 13 passed.
- Inspection/Inspector/panel-bridge focused suites — 14 passed across 3 files.
- `npm test` — 21 test files, 178 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite transformed 631 modules and emitted `plugin/dist`. The
  existing large-scene chunk warning remains.
