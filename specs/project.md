# Tenon

> A browser-based, schema-driven 3D entity and scene editor delivered as one Exo editor plugin.

## Scope

- **In:** authoring schema bundles, project manifests, reusable scenes and levels, and
  scene composition (instances, promotions, slots); event authoring and an editor-local
  runtime harness for binding and emitting host-visible events; generator-enabled GLB
  parsing, payload validation, per-entity generator values, host execution, viewport
  preview, a disposable `.tenon` cache, and non-parametric GLB export; live validation; one
  Exo plugin with format-specific frame editors; demo workspaces; static deployment.
- **Out:** engine runtime and engine classes; CLI build, bake, and playtest; runtime event
  execution; generator runtime bake; lightmaps; 2D views; mesh, UV, or material authoring;
  cross-file refactors; Exo workspace internals.

## Users

- **Technical designer** — authors schemas, scenes, and levels in the browser without
  hand-editing JSON.
- **Engine/runtime developer** — consumes the schema contract and runtime build; relies on
  qualified concrete definition IDs and flat runtime properties.
- **Project maintainer** — installs the Exo plugin, pins compatible shell and SDK versions,
  and runs the demo workspaces.

## Goals

- Author a schema bundle with definitions, composition, fields, enums, events, imports, and
  live validation, then save and reload it. (`../docs/roadmap.md` M1)
- Edit the project import map and validate every schema and scene in one project.
  (`../docs/roadmap.md` M2)
- Author scenes and levels with a 3D viewport, entity placement, transforms, hierarchy,
  assets, scene instances, promotions, and slots. (`../docs/roadmap.md` M2)
- Bind and emit host-visible events in the editor runtime harness, with typed payloads and a
  transient preview, without writing runtime state into the scene. (`../docs/roadmap.md` M3)
- Read generator-enabled GLBs, validate their `TENON_generator` payloads, store per-entity
  generator values in the scene, execute them through the sandboxed host for a viewport
  preview, cache the resulting node GLBs under a disposable `.tenon` folder, and export a
  node bake as a normal non-parametric asset. (`feature-generators.md`, stages 01–04)
- Keep authoring data engine-agnostic; the plugin edits and validates authoring JSON and
  never writes runtime build output. (`../AGENTS.md` model invariants)
- Run as one Exo plugin; the shell owns workspace, tabs, dirty state, saves, consent, and
  theme. (`../AGENTS.md` editor host invariants)
- Keep format editors generic so adding a definition does not require editor code.
- Demonstrate M1–M3 end to end in the example workspaces. (`../examples/`)

## Non-goals

- Engine runtime event execution, generator caching and export, lightmap baking, runtime
  build, and playtest; the engine runtime and M4–M6 remain design-only.
  (`../docs/roadmap.md`)
- A general-purpose 3D modeling tool; Tenon does not author meshes, UVs, or materials.
- Authoring engine behavior or engine classes; behavior lives in the engine.
- Editing `exo.json` or `.exo/**`, or managing multiple projects in one workspace.
- Cross-file refactors and background rewrites.
- A plugin-hosted build pipeline or build artifact writer.

## Glossary

- **Schema bundle:** versioned, namespaced JSON containing enums and entity definitions.
- **Definition:** an entity type declaration. A concrete definition is instantiable; an
  abstract definition is non-instantiable and hidden from the palette.
- **Composition:** schema/build-time inclusion of fields, defaults, and events from other
  definitions. It never contributes engine classes, behavior, or instantiability.
- **Project:** a workspace rooted at `project.json`, which maps schema namespaces to
  locations. One Exo workspace is one Tenon project.
- **Scene:** a saved entity tree with one root, reusable and instanceable.
- **Level:** a scene document under `levels/` used as the top-level world.
- **Scene instance:** an atomic node that references another scene, carries a transform, and
  overrides root or promoted properties.
- **Promotion:** an alias from a direct child field or event to the scene root.
- **Slot:** a named child transform exposed by a scene for host attachment.
- **Format editor:** the Exo frame for one authoring format. Current formats are project,
  schema, and scene/level. Generator-enabled GLBs are assets, not a separate editor format.
- **Generator-enabled GLB:** a `.glb` asset carrying a `TENON_generator` node extension. The
  extension supplies the generator descriptor, parameter schema/values, source/hash, and a
  baked fallback subtree.
- **Generator node:** the glTF node carrying `TENON_generator`; its children are the baked
  output. One GLB may contain several generator nodes.
- **Generator values:** the per-entity, per-`assetRef`, per-node parameter map stored in the
  scene. They are authoritative; the GLB payload values are defaults.
- **Generator host:** the sandboxed TENON iframe runtime that executes a generator source and
  returns a validated GLB. The live GitHub Pages demo host is the default; a production host
  needs a dedicated origin.
- **Generator cache:** the disposable `.tenon/generators/` files that hold successful per-node
  bakes. The cache is derived from scene values and the GLB; deleting it only forces a re-bake.
- **Runtime build:** engine-specific output produced outside the plugin by the Tenon
  CLI/CI. It is not authored or written by this repository's plugin.
- **Runtime harness:** the scene editor's in-memory debug surface for binding host-visible
  events by name, emitting payloads, previewing reactions, and inspecting a log. It is not
  the engine runtime and never writes authoring data.
- **`basic3d`:** builtin, immutable, read-only schema shipped with both the plugin and the
  engine.

## Current status

M1, M2, and M3 are implemented. The plugin ships the project hub, New Schema and New Scene
commands, the schema editor, the project import-map editor with project-wide validation, and
the scene/level editor with the three.js viewport, shell Hierarchy & Assets/Inspector/
Inspection panels, entity and scene palettes, asset placement, draggable hierarchy ordering
and reparenting, scene instances, field and event promotions, slots, attachments, undo/redo,
and save/conflict handling. The scene
editor includes a runtime event harness that binds host-visible events by name, emits
payload-less and typed-payload events, previews a transient rotation reaction, and logs the
results without changing authoring data. The project, schema, and scene editors share one
per-document snapshot history with selection restoration and Exo shell undo/redo intents;
frame controls and shortcuts remain the fallback for older shells.

The generator runtime is implemented through viewport preview, a disposable `.tenon` cache,
and export: referenced generator-enabled GLBs are parsed and validated, the scene stores
per-entity/per-`assetRef`/per-node values, the scene frame executes nodes through the live
TENON host sandbox using the generator-owned CDN import map, including nodes owned by scenes
reached through scene instances, the Generators drawer edits parameters and re-bakes,
successful node GLBs are cached and reloaded before the host, and a ready node can be exported
as a normal non-parametric GLB. The M2 example workspace demonstrates the full path. Build and runtime
bake remain planned. M5 (lightmaps) and M6 (1.0 evaluation) remain design-only. Do not
describe their behavior as current.

## Evidence

- `../README.md` — implemented scope and status.
- `../docs/editor-concept.md` — core model and authoring workflow.
- `../docs/roadmap.md` — milestone definitions and M1–M3 acceptance.
- `../docs/technical-decisions.md` — data model, pipeline, formats, and host boundary.
- `../AGENTS.md` — model and editor host invariants.
- `../examples/m1-workspace/` and `../examples/m2-workspace/` — runnable demos.
- `feature-generators.md` — generator-enabled GLB requirements.
- `../plugin/src/core/generator.ts` and `generator-assets.ts` — parser and asset loading.
- `../plugin/src/scene/generator-runtime.ts`, `generator-cache.ts`, and `generator-preview.ts`
  — host execution, cache, preview, and export bytes.
- `../vendor/VENDORED.md` — pinned TENON host SDK.
- `../examples/m2-workspace/assets/generated-box.glb` — generator-enabled example asset.
- `../changes/archive/20261203-1641-change-generator-runtime/` — implemented stages 01–04.
