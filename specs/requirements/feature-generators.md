# Feature: Generator-enabled GLBs

A GLB carrying the `TENON_generator` extension is Tenon's generative asset format. The editor
parses and validates the payload, stores per-entity generator values in the scene, executes
the generator through the sandboxed host, and previews the returned GLB. Caching and export
are later stages.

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

- `GEN-HOST-RUN` — Generators execute in the host sandbox.
  When a generator node has a valid payload and resolved values, the system shall execute it
  through the configured TENON Generator Host iframe and receive a validated GLB.
  Why: the payload is a recipe; the host is the sandboxed executor.
  Fit: a fixture generator run against the live host returns a GLB and stats.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`GeneratorHostRunner`),
  `vendor/tenon-sdk/`, `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-HOST-PREVIEW` — Successful bakes replace only the generated subtree.
  When a host run succeeds, the system shall attach the returned GLB root under the matching
  generator node, remove that node's baked children, and preserve the wrapper's name and
  transform; on failure it shall keep the baked fallback visible.
  Why: the wrapper node is the stable instance and the baked subtree is the fallback.
  Fit: a generated box replaces the baked mesh; an invalid generator leaves the baked mesh.
  Evidence: `plugin/src/scene/generator-preview.ts` (`applyGeneratorPreviews`),
  `plugin/src/scene/Viewport.tsx`, `plugin/src/scene/generator-preview.test.ts`.

- `GEN-NESTED-PREVIEW` — Referenced scenes preview their generators.
  When a scene instance references a scene containing generator-enabled entities, the system
  shall resolve those nodes from the referenced scene's stored values, read a matching cache
  entry or execute them through the host, and render the result inside the instance without
  exposing the internals as editable.
  Why: composition must preserve parametric assets, and the baked GLB subtree is only a
  fallback.
  Fit: a level instances a scene with a non-default generator value and shows the generated or
  cached mesh; the level cannot edit or serialize the referenced values.
  Evidence: `plugin/src/scene/generator-instances.ts` (`reachableScenes` resolution),
  `plugin/src/scene/SceneEditor.tsx` (`editableGeneratorInstances`),
  `plugin/src/scene/Viewport.tsx` (`generatorPreviewGroupKey`),
  `plugin/src/scene/SceneEditor.test.tsx`.

- `GEN-HOST-PARAMS` — Parameters are edited in the scene editor.
  When an entity with a generator-enabled asset is selected, the system shall show each
  generator node's descriptor-driven parameter form; an edit shall update the scene
  `generators` values, mark the scene dirty, and trigger a re-bake.
  Why: parameters are scene data and must be authored with the scene.
  Fit: changing `radius` updates the viewport and the saved scene contains the new value.
  Evidence: `plugin/src/scene/GeneratorDrawer.tsx`, `plugin/src/scene/SceneEditor.tsx`,
  `plugin/src/scene/GeneratorDrawer.test.tsx`, `plugin/src/scene/SceneEditor.test.tsx`.

- `GEN-PARAMETER-PRESETS` — Presets apply validated partial values.
  When an enum parameter changes to a value matching a key in `parameters.presets`, the
  system shall apply that preset's valid values over the current value map, preserve
  parameters the preset does not mention, and shall not reapply the preset after later
  individual edits.
  Why: presets are coupled colour sets, and stale explicit values otherwise override the
  generator's own preset overlay.
  Fit: selecting each preset key changes its declared controls; a later colour edit persists
  while the other preset values stay.
  Evidence: `plugin/src/core/generator.ts` (`applyGeneratorPreset`),
  `plugin/src/scene/GeneratorDrawer.tsx`, `plugin/src/core/generator.test.ts`,
  `plugin/src/scene/GeneratorDrawer.test.tsx`.

- `GEN-PARAMETER-RESET` — Preset and manual edits can be reset.
  The system shall offer a per-node reset that restores the baked `parameters.values` and
  removes the node's scene override, rather than restoring the last applied preset.
  Why: the payload values are the asset's reference state and must remain recoverable.
  Fit: after applying a preset or editing a control, reset shows and saves the baked values
  and the scene no longer contains that node override.
  Evidence: `plugin/src/scene/GeneratorDrawer.tsx`,
  `plugin/src/scene/SceneEditor.tsx` (`resetGeneratorValues`),
  `plugin/src/scene/GeneratorDrawer.test.tsx`, `plugin/src/scene/SceneEditor.test.tsx`.

- `GEN-HOST-AUTORUN` — Generator nodes run on scene open, cache first.
  When a scene opens and a generator node has no current preview, the system shall load a
  matching `.tenon` cache entry first and otherwise queue a host run without a consent prompt,
  exposing queued/running/ready/error status.
  Why: scene values are authoritative, the sandbox is the execution boundary, and reloads
  should not repeat work.
  Fit: a cache hit shows the preview without a host session; a miss runs and caches.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`useGeneratorRuntime`),
  `plugin/src/scene/GeneratorDrawer.tsx`, delegated Exo-shell check.

- `GEN-HOST-ERROR` — Host failures are contained.
  If the host is unavailable, source acquisition or hash verification fails, or output
  validation fails, then the system shall report a stable error and keep the scene editable
  with the baked fallback.
  Why: a generator failure must not corrupt authoring data or block editing.
  Fit: an unreachable host and a corrupt source both show an error and leave Save usable.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`resolveGeneratorSource`,
  `GeneratorHostRunner`), `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-HOST-CONFIG` — The host URL is configurable.
  The system shall default to `https://mode777.github.io/tenon-generator-host/v1/embed.html`
  and allow the scene editor to use a different host URL without code changes.
  Why: the demo profile is non-production; a production host uses a dedicated origin.
  Fit: the scene editor accepts a host URL prop and the live default connects.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`DEFAULT_GENERATOR_HOST_URL`),
  `plugin/src/scene/SceneEditor.tsx` (`generatorHostUrl`).

- `GEN-HOST-DISPOSE` — Host resources are disposed.
  When the scene editor closes, the system shall dispose sessions, close the host client and
  remove the iframe.
  Why: an open host iframe and execution realm must not outlive the document.
  Fit: unmounting the editor leaves no host iframe or pending run.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`dispose`),
  `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-CACHE-KEY` — Cache identity is content-addressed.
  The system shall derive a cache key from the parsed asset hash, generator node identity,
  full scene values, generator source hash, runtime, and import map, and shall use a filename
  containing a short hash of that key.
  Why: a stale cache must never be loaded after a source, value or CDN map change.
  Fit: changing a value, the GLB or the import map produces a different cache path.
  Evidence: `plugin/src/scene/generator-cache.ts` (`generatorCacheKey`,
  `generatorCachePath`), `plugin/src/scene/generator-cache.test.ts`.

- `GEN-CACHE-READ` — Cache hits avoid the host.
  When a matching cache entry exists, the system shall read and preview it instead of creating
  a host session or running the generator.
  Why: reloads should not repeat work or depend on the network.
  Fit: a second scene open with an unchanged node does not call the host and shows the cached
  preview.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`useGeneratorRuntime`),
  `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-CACHE-WRITE` — Successful bakes are cached automatically.
  When a host run succeeds and cache writes are available, the system shall write the returned
  GLB under `.tenon/generators/<scene>/...` without a Save As dialog.
  Why: the cache is derived workspace data.
  Fit: after a first run the expected `.tenon` GLB exists and a reload uses it.
  Evidence: `plugin/src/scene/generator-cache.ts` (`ExoGeneratorCache.write`),
  `plugin/src/scene/generator-runtime.ts`, delegated Exo-shell check.

- `GEN-CACHE-PRUNE` — Stale scene entries are removable.
  The system shall prune cache files for each scene that owns resolved generator nodes,
  including scenes reached through a scene instance, when they are not referenced by the
  current node keys for that scene, and shall surface `too-large`/`quota-exceeded` failures
  without blocking the preview.
  Why: Exo gives each plugin a 64 MiB session budget and old variants are disposable.
  Fit: old value variants disappear from open and referenced scenes; a quota failure still
  leaves a working preview.
  Evidence: `plugin/src/scene/generator-cache.ts` (`prune`),
  `plugin/src/scene/generator-runtime.ts` (`useGeneratorRuntime`),
  `plugin/src/scene/generator-cache.test.ts`, `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-CACHE-DEGRADE` — Cache is optional.
  If the shell lacks `workspace:files`, the workspace is read-only, or cache storage fails, the
  system shall continue to run and preview generators without writing a cache.
  Why: older shells and read-only workspaces must still work.
  Fit: a read-only workspace shows a working preview and a cache-unavailable notice.
  Evidence: `plugin/src/scene/generator-cache.ts` (`available`),
  `plugin/src/scene/generator-runtime.ts`, `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-CACHE-DISPOSABLE` — The cache is never authoring data.
  The system shall treat `.tenon/` as disposable, exclude it from Save and validation, and
  document that deleting it only forces regeneration.
  Why: scene values remain the source of truth.
  Fit: deleting `.tenon` and reopening regenerates the preview; scene JSON is unchanged.
  Evidence: `plugin/src/scene/generator-cache.ts`, `../.gitignore`,
  `examples/m2-workspace/README.md`.

- `GEN-EXPORT` — A ready node bake can become a normal asset.
  When a generator node has a current ready preview or cache entry, the system shall let the
  user export its validated GLB through the shell New File dialog as a new `assets/` file.
  Why: a generated mesh must be usable without the generator or host.
  Fit: the exported file has no `TENON_generator` extension and can be placed as an `assetRef`.
  Evidence: `plugin/src/scene/SceneEditor.tsx` (`exportGenerator`),
  `plugin/src/scene/GeneratorDrawer.tsx`, `plugin/src/scene/SceneEditor.test.tsx`,
  delegated Exo-shell export check.

- `GEN-EXAMPLE` — The example workspace demonstrates the runtime.
  The M2 example workspace shall include a generator-enabled GLB, a scene entity with full
  values, and documentation of preview, cache, and export.
  Why: the M4 generator path needs a concrete, runnable demo.
  Fit: the example validates; opening the level shows a generator node and `READY`.
  Evidence: `examples/m2-workspace/assets/generated-box.glb`,
  `examples/m2-workspace/levels/level01.scene.json`,
  `plugin/src/core/example-workspace.test.ts`.

- `GEN-DOCS` — The design authority describes the GLB-only model.
  The design docs shall describe generator-enabled GLBs, scene values, host preview, cache,
  export, and build/runtime handoff, and shall no longer present
  `generators/<name>/generator.json` or a generator editor as current.
  Why: docs are design authority and must not contradict the implementation.
  Fit: targeted grep finds no current old-model references outside the superseded TD-11 note.
  Evidence: TD-34, `AGENTS.md`, `docs/editor-concept.md`, `docs/roadmap.md`, `README.md`.

- `GEN-IMPORTS-FORWARD` — Tenon forwards the generator import map.
  When a generator node is executed, the system shall include its parsed
  `generator.imports` map in the host session descriptor.
  Why: the CDN-only host resolves bare specifiers from this map.
  Fit: a fake host captures the exact imports map from the descriptor.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`generatorDescriptor`),
  `plugin/src/scene/generator-runtime.test.ts`.

- `GEN-IMPORTS-VALIDATE` — Missing or invalid imports are actionable.
  The system shall report a validation warning when a generator has no usable `three` import
  mapping or an invalid import entry, and shall still attempt the host run.
  Why: the host owns the hard CDN failure, while authoring validation should surface the issue.
  Fit: a generator without `three` shows a warning and still reaches the host.
  Evidence: `plugin/src/core/generator.ts` (`generator-imports` warning),
  `plugin/src/core/generator.test.ts`.

- `GEN-IMPORTS-IDENTITY` — Imports participate in cache and session identity.
  The system shall include a sorted representation of the imports map in the cache key and
  host session key, so changing the map invalidates the bake and session.
  Why: the same source can produce different results against different CDN modules.
  Fit: changing only `generator.imports` yields a different cache path and session.
  Evidence: `plugin/src/scene/generator-runtime.ts` (`sessionKey`),
  `plugin/src/scene/generator-cache.ts` (`generatorCacheKey`), tests.

- `GEN-IMPORTS-COMPAT` — The host client preserves imports.
  The system shall preserve the imports field through the vendored host protocol and SDK so
  the host receives the map unchanged.
  Why: the host now requires generator-owned import maps for CDN resolution.
  Fit: `validateCreateSession` round-trips the exact map and the live host accepts it.
  Evidence: `vendor/tenon-protocol/`, `vendor/tenon-sdk/`,
  `plugin/src/scene/generator-runtime.test.ts`.

## Sources

- `plugin/src/core/generator.ts`
- `plugin/src/core/generator-assets.ts`
- `plugin/src/core/scene.ts`
- `plugin/src/core/project.ts`
- `plugin/src/scene/SceneEditor.tsx`
- `plugin/src/scene/GeneratorDrawer.tsx`
- `plugin/src/scene/generator-runtime.ts`
- `plugin/src/scene/generator-cache.ts`
- `plugin/src/scene/generator-preview.ts`
- `plugin/src/project-editor/ProjectEditor.tsx`
- `plugin/src/core/generator.fixtures.ts`
- `vendor/tenon-sdk/`
- `vendor/tenon-protocol/`
- `changes/archive/20261204-0923-change-generator-imports.md`
- `changes/archive/20261204-1155-bugfix-generator-parameter-presets.md`
- `changes/archive/20261204-1304-bugfix-nested-scene-generators.md`
- `changes/archive/20261203-1641-change-generator-runtime/01-generator-glb-model.md`
- `changes/archive/20261203-1641-change-generator-runtime/02-host-preview.md`
- `changes/archive/20261203-1641-change-generator-runtime/03-tenon-cache.md`
- `changes/archive/20261203-1641-change-generator-runtime/04-export-example-docs.md`
