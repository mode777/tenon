# Feature: Generator-enabled GLBs

A GLB carrying the `TENON_generator` extension is Tenon's generative asset format. The current
data foundation parses and validates the payload, stores per-entity generator values in the
scene, and renders the baked fallback. Generator execution, caching, and export are later
stages.

## Requirements

- `GEN-GLB-ASSET` — A generator-enabled GLB is the generative asset definition.
  When a scene entity's effective `assetRef` field points to a GLB carrying
  `TENON_generator`, the system shall treat that GLB as the generative asset definition and
  shall not require a `generators/` directory or a separate generator definition document.
  Why: the GLB payload is the only generative format and assets are placed through `assetRef`.
  Fit: a scene referencing a generator GLB validates and renders without a `generators/**`
  file.
  Evidence: `plugin/src/core/generator.ts` (`parseGeneratorGlb`),
  `plugin/src/core/generator-assets.ts`, `plugin/src/core/scene.ts`
  (`validateEntityGenerators`).

- `GEN-PAYLOAD` — The generator payload is parsed safely.
  When the editor reads a referenced GLB, the system shall parse the GLB container, JSON
  chunk, `extensionsUsed`/`extensionsRequired`, and every
  `nodes[].extensions.TENON_generator` payload, and shall report a validation issue instead of
  throwing for malformed containers, unsupported payload versions/formats, or unsupported ABI
  kinds.
  Why: the payload is the only definition source and malformed files must not break the editor.
  Fit: valid one-node and multi-node fixtures parse; malformed container, missing JSON,
  wrong version, unsupported format/ABI, and `extensionsRequired` cases produce stable issues.
  Evidence: `plugin/src/core/generator.ts` (`parseJsonChunk`, `parseGeneratorPayload`),
  `plugin/src/core/generator.test.ts`.

- `GEN-PARAMETER-SCHEMA` — Generator parameters are validated.
  The system shall validate parameter descriptors for `number`, `integer`, `boolean`,
  `string`, and `format: color`, including defaults, enums, bounds, and `multipleOf`, and
  shall resolve the effective value map for a node.
  Why: values must be safe to pass to the generator host.
  Fit: each supported type and an invalid default, value, enum, and bound case has a test.
  Evidence: `plugin/src/core/generator.ts` (`descriptorFrom`, `validateGeneratorValues`),
  `plugin/src/core/generator.test.ts`.

- `GEN-SCENE-VALUES` — Scene values are authoritative.
  A scene entity shall carry an optional `generators` envelope keyed by its effective
  `assetRef` field names; each entry shall contain a node list with `node`, optional `name`,
  and a full value map, and those values shall take precedence over the GLB payload values.
  Why: the scene is authoritative for values and must regenerate assets without the cache.
  Fit: save/reload round-trips the envelope; a scene value overrides the GLB value; an omitted
  entry falls back to the GLB values with a warning.
  Evidence: `plugin/src/core/scene.ts` (`SceneGeneratorNode`, `SceneGeneratorAsset`,
  `validateEntityGenerators`), `plugin/src/core/scene.test.ts`.

- `GEN-MULTI-NODE` — Multiple generator nodes are supported.
  When a GLB contains multiple `TENON_generator` nodes, the system shall match scene entries by
  node name first and index second, and shall reject duplicate scene entries, unknown nodes,
  and duplicate generator-node names.
  Why: the extension allows multiple generators per asset.
  Fit: a two-node fixture lists both; name/index matching and duplicate/unknown cases have
  tests.
  Evidence: `plugin/src/core/generator.ts` (`findGeneratorNode`),
  `plugin/src/core/scene.ts`, `plugin/src/core/generator.test.ts`,
  `plugin/src/core/scene.test.ts`.

- `GEN-VALIDATION` — Generator references are validated live.
  When a scene contains generator entries, the system shall report errors for a key that is
  not an effective `assetRef` field, a missing or non-generator asset, an entity with `scene`
  and `generators`, and invalid values, and shall report a warning when a generator node has
  no scene entry.
  Why: validation must catch broken references without blocking Save.
  Fit: each case produces a stable issue code in scene and project validation tests.
  Evidence: `plugin/src/core/scene.ts`, `plugin/src/core/project.ts`,
  `plugin/src/scene/SceneEditor.tsx`, `plugin/src/project-editor/ProjectEditor.tsx`.

- `GEN-FALLBACK` — The baked subtree remains the fallback.
  When no generator execution or cache exists, the system shall continue to render the GLB's
  baked subtree.
  Why: the extension is optional and a viewer must render the baked mesh without executing the
  generator.
  Fit: a generator fixture loads through `GLTFLoader` without a host or cache call.
  Evidence: `plugin/src/core/generator.test.ts` (`baked fallback`),
  `plugin/src/scene/Viewport.tsx`.

## Sources

- `plugin/src/core/generator.ts`
- `plugin/src/core/generator-assets.ts`
- `plugin/src/core/scene.ts`
- `plugin/src/core/project.ts`
- `plugin/src/scene/SceneEditor.tsx`
- `plugin/src/project-editor/ProjectEditor.tsx`
- `plugin/src/core/generator.fixtures.ts`
- `changes/change-generator-runtime/01-generator-glb-model.md`
