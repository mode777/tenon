# Multi-stage change: generator runtime
Status: synced
Created: 2026-12-03

## 1. Proposal

Tenon's generator model is still design-only and assumes project-level
`generators/<name>/generator.json` files, an entity `generator` prop, and a separate generator
editor. That model does not fit generator-enabled GLBs or the existing asset pipeline.

Replace it with a GLB-centric model. A GLB carrying `TENON_generator` is the only supported
generative asset format. The GLB carries the generator descriptor, parameter schema,
source/hash, and baked fallback. The scene entity stores per-assetRef, per-node parameter
values. The scene editor executes the generator through the isolated iframe host, previews the
returned GLB, and caches each node bake under `.tenon/generators/`. A cached bake is loaded on
the next scene load; a miss regenerates from the scene values. A node bake can be exported as
a non-parametric GLB asset.

Exo `0.14.0` / SDK `1.12.0` general workspace file operations make the cache writable without
a special cache API. The CLI/runtime bake is a separate follow-up change.

## 2. Goals & Non-Goals

- **Goals:** parse and validate `TENON_generator`; store per-entity/per-node values in the
  scene; show and edit parameters; execute the generator through the host; preview the baked
  GLB; auto-run on cache miss; cache bakes in `.tenon`; load cache before the source baked
  subtree; export a non-parametric GLB; support multiple generator nodes per GLB; remove the
  old generator-definition/editor model from the design.
- **Non-goals:** CLI build, runtime bake, runtime viewer, engine runtime, lightmaps, mesh/UV/
  material authoring, generator code authoring, per-instance generator promotions, a consent
  UI, a special Exo cache API, and `.tenon` lifecycle management beyond plugin pruning.

## 3. Decisions

- **GLB is the only generative asset format.** No `generators/*/generator.json`, no separate
  generator editor. Why: the user chose the GLB payload as the single format; the existing
  asset pipeline already treats GLBs as assets.
- **Scene values are authoritative.** Each entity stores a `generators` envelope keyed by
  `assetRef` field, with a node list and full resolved values. Why: the scene must regenerate
  the same assets without the cache, and the build can read the same values.
- **Multiple generator nodes per GLB are supported.** Why: the extension allows them; the
  field-keyed envelope can address each node.
- **Cache path includes scene, entity, field, node, and a key hash.**
  `.tenon/generators/<scene-path>/<entityId>-<field>-<nodeId>-<keyHash>.glb`. Why: entity IDs
  are unique per scene, not per project; the hash is the freshness check and avoids stale
  reads without a sidecar.
- **Cache writes use general Exo file operations.** `mkdir`, `writeFile`, `deleteFile`,
  `deleteDirectory`, `listDirectory`, `stat`. No cache-specific API. Why: Exo `0.14.0` closes
  the write gap; `workspace:files` is the accepted broad-write permission.
- **Each cache file is the host's per-node output GLB.** The viewport loads the source GLB and
  attaches the cached output under the matching generator node. Why: the host returns one
  root per run; this preserves the source wrapper's name/transform without merging GLBs.
- **No consent gate.** Generators auto-run in the isolated host sandbox on cache miss. Why:
  same-origin plugin storage is unavailable; the user accepted the sandbox as the boundary.
  This is a documented deviation from `TENON_generator`'s explicit-action rule.
- **Parameters follow the extension schema.** Scalar types and colour only; a seed is a normal
  integer parameter. Why: the GLB payload is the single parameter model.
- **Export is per node.** A cached/generated node GLB is written as a non-parametric asset
  through `requestNewFile`. Why: the cache is already the host output; exporting the whole
  multi-node asset would require GLB merging.
- **`.tenon/` is disposable and gitignored.** Why: cache data must never be source data; scene
  values regenerate it.
- **Exo floor is `0.14.0` / SDK `1.12.0`.** Add `workspace:files` and re-prompt consent. Why:
  the cache needs general file writes.

## 4. Roadmap

- [x] `01-generator-glb-model`: parse `TENON_generator`, add the scene `generators` envelope
  and validation, and add a fixture GLB — depends on: none. Synced.
- [x] `02-host-preview`: integrate the iframe host, parameter UI, auto-run queue, and
  multi-node viewport preview — depends on: `01-generator-glb-model`. Synced.
- [x] `03-tenon-cache`: upgrade Exo SDK/manifest to `workspace:files`, implement automatic
  `.tenon` cache read/write/prune, and load cache before the source bake — depends on:
  `02-host-preview`. Synced.
- [x] `04-export-example-docs`: non-parametric node export, generator-enabled example scene,
  and replacement of the old generator docs/spec deltas — depends on: `03-tenon-cache`. Synced.

Each numbered stage is a change document using `change.md`. Detail only the next stage whose
dependencies are synced.

## 5. Open questions

- **Host URL and protocol.** The updated host is not in the repository. Stage 02 uses a
  configurable adapter against protocol 1 and a pinned runtime until the updated spec/URL is
  confirmed.
- **Cache pruning policy.** The 64 MiB session budget requires cleanup. Stage 03 prunes
  unreferenced scene entries first, then surfaces `quota-exceeded` for the current bake.
- **Export wrapper transform.** Stage 04 decides whether to bake the source wrapper transform
  into the exported node GLB. Recommended: yes, so the exported mesh matches the viewport.
- **Build/runtime bake.** Out of scope; follow-up change. The scene values are the intended
  build input.

## 6. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| `workspace:files` is broad write access | Scope all writes to `.tenon/` and exported assets; validate paths; document the permission; rely on Exo's path/reserved/quota checks |
| Auto-run executes untrusted generator code | Use the host's opaque-origin sandbox, timeouts, output validation, and a bounded run queue; document the deviation from the extension's consent rule |
| Cache grows past 64 MiB or 8 MiB per file | Content-addressed keys, prune unreferenced entries, skip cache on `too-large`/`quota-exceeded`, keep preview working |
| Stale cache after parameter/source/runtime changes | Include asset content hash, values, generator source hash, runtime and host version in the key |
| Host runtime is three `0.180.0` while Tenon uses `0.187` | Generators run in the host's pinned runtime; the returned GLB is runtime-agnostic; document the generator API version |
| Multi-node GLB handling adds complexity | Field-keyed node lists, node name/index matching, per-node cache files, one attach path in the viewport |
| Old generator docs drift across `AGENTS.md`, docs, and roadmap | Stage 04 replaces every copy; `nsx-sync` merges the baseline specs |
| Extension is provisional and unregistered | Treat it as Tenon's current format, pin the payload version, validate unknown fields, and surface format-version errors |
