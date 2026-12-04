# Bugfix: nested scene generators

Status: synced
Created: 2026-12-04

## 1. Symptom

- Observed: when a scene containing a generator-enabled `assetRef` entity is instanced by
  another scene, the instance renders the GLB's baked mesh. The generator is neither run nor
  loaded from `.tenon` cache, even when the owning scene stores generator values that differ
  from the baked defaults.
- Expected: a scene instance renders its referenced scene with generator nodes resolved from
  that scene's stored values; the generated or cached result replaces the baked subtree, and
  instance internals remain read-only. Source: user bug report, 2026-12-04;
  `GEN-HOST-AUTORUN`, `GEN-CACHE-READ`, `GEN-HOST-PREVIEW`, `COMP-ATOMIC`.
- Reproduce: open a level that instances a scene whose mesh entity references a
  `TENON_generator` GLB and stores non-default generator values. Compare the instance in the
  level viewport with the referenced scene opened directly: the direct scene shows the
  generated result, the instance shows the baked GLB mesh.

## 2. Root Cause

Generator resolution starts from the open document only. `resolveSceneGeneratorInstances`
maps `document.entities`, and `resolveEntityGeneratorInstances` returns `[]` for a scene
instance entity (`entity.scene`), so entities inside referenced scenes never become
`ResolvedGeneratorNode`s and are never queued for a cache read or host run.
`plugin/src/scene/generator-instances.ts:51`, `:86-93`.

Even if resolution were recursive, two further blockers keep the baked mesh visible:

- The scene editor derives generator asset paths from the open scene alone
  (`generatorAssetPaths([{ path, scene: doc }])`), so the referenced scene's `.glb` is never
  parsed into `context.generatorAssets` (`plugin/src/scene/SceneEditor.tsx:123-127`,
  `plugin/src/core/generator-assets.ts:22-38`).
- The viewport deliberately discards previews while rendering a referenced document
  (`document === hostDocument ? ... : undefined`), so a nested preview would still not be
  applied (`plugin/src/scene/Viewport.tsx:353`).

Evidence: failing proof test below; `resolveSceneGeneratorInstances` returns `[]` for a
level containing one scene instance. Same cause elsewhere: no other consumer resolves
generator instances; `ProjectEditor` already loads every workspace scene's generator assets.

## 3. Proof

- Test: `plugin/src/scene/generator-instances.test.ts` › `resolves generator nodes from the
  scene values of a referenced scene` — run:
  `cd plugin && npx vitest run src/scene/generator-instances.test.ts`
- Failure before fix:

```text
AssertionError: expected [] to have a length of 2 but got +0

- Expected
+ Received

- 2
+ 0

 ❯ src/scene/generator-instances.test.ts:115:19
```

- [x] Confirmed red for the stated root cause

## 4. Fix Plan

- [x] T1 Resolve generator nodes recursively through scene references: visit each reachable
  scene document once, use that document's own path and stored `generators` values, mark
  referenced-scene nodes as nested, and scope their keys by scene path so equal entity IDs in
  different scenes cannot collide. Keep `resolveEntityGeneratorInstances` returning `[]` for
  a scene-instance entity itself. Files: `plugin/src/scene/generator-instances.ts`,
  `plugin/src/scene/generator-instances.test.ts` — verify:
  `cd plugin && npx vitest run src/scene/generator-instances.test.ts`.
- [x] T2 Load generator assets from the open document and every scene reachable through scene
  references. Add one small closure helper over `context.scenes` and use it from
  `SceneEditor`; leave `ProjectEditor`'s all-scene scan unchanged. Files:
  `plugin/src/core/scene.ts`, `plugin/src/core/scene.test.ts` (or
  `plugin/src/core/generator-assets.test.ts`), `plugin/src/scene/SceneEditor.tsx` — verify:
  `cd plugin && npx vitest run src/core/scene.test.ts src/core/generator-assets.test.ts`.
- [x] T3 Publish nested previews under scene-scoped keys and apply them while rendering a
  referenced scene. Key previews by entity ID for the open document and by scene path plus
  entity ID for nested documents; pass them through `SceneInstanceNode` nodes instead of
  dropping them. Keep the Generators drawer, badge, value edits, reset, and export limited to
  nodes owned by the open document. Files: `plugin/src/scene/generator-runtime.ts`,
  `plugin/src/scene/Viewport.tsx`, `plugin/src/scene/SceneEditor.tsx`,
  `plugin/src/scene/SceneEditor.test.tsx` — verify:
  `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] T4 Prune the disposable cache once per owning scene when resolved nodes come from more
  than one scene. Replace the single `instances[0]?.scenePath` prune with grouping by
  `node.scenePath`. Files: `plugin/src/scene/generator-runtime.ts`,
  `plugin/src/scene/generator-runtime.test.ts` — verify:
  `cd plugin && npx vitest run src/scene/generator-runtime.test.ts`.
- [x] T5 Prove the user-visible path with a scene-editor integration test: a level instances a
  scene that stores non-default generator values; the fake host runs the node, the preview is
  exposed for the referenced scene entity, and the saved level document is unchanged. Files:
  `plugin/src/scene/SceneEditor.test.tsx` — verify:
  `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] T6 Document nested generator previews and run the ship gate. Files:
  `docs/technical-decisions.md` (TD-34), `docs/editor-concept.md` (Generators) — verify:
  `npm test`, `npm run typecheck`, `npm run build`.

## 5. Spec Impact

- Added: `GEN-NESTED-PREVIEW` — When a scene instance references a scene containing
  generator-enabled entities, the editor shall resolve those nodes from the referenced
  scene's stored values, read a matching cache entry or run them through the host, and render
  the result inside the instance without making the internals editable.
  Why: composition must preserve parametric assets; the baked GLB subtree is only a fallback.
  Fit: a level instances a scene with a non-default generator value and shows the generated
  or cached mesh; editing the level cannot change the referenced scene's values.
- Changed: `GEN-CACHE-PRUNE` — prune cache files for **each scene that owns resolved
  generator nodes** and not only the open scene; previously only the open scene's cache was
  pruned. Why: nested nodes cache under their owning scene.
- Architecture: generator resolution becomes a read-only traversal of the open document and
  its reachable scene documents. Scene-instance internals still have no edit path; only
  previews and run status are derived. Alternative considered and rejected: copying generator
  values onto instances, which would break `COMP-ATOMIC` and TD-34's no-per-instance-overrides
  rule.

## 6. Risks & Regressions

| Risk | Mitigation |
|---|---|
| Scene reference cycles or repeated instances loop the resolver or run a node twice | Visit each canonical scene path once; keep validation's cycle reporting; deduplicate resolved nodes by scoped key |
| Preview keys collide across scenes or with host entities | Keep entity-ID keys for the open scene and use scene-path-qualified keys only for nested nodes |
| Nested nodes appear in the drawer and edits target a same-named host entity or fail | Mark nested nodes and filter drawer, badge, edits, reset, and export to open-document nodes |
| Loading every project asset on scene open | Compute the closure of referenced scenes only, not every workspace scene |
| Nested cache entries are never pruned or prune deletes the wrong scene's files | Group resolved nodes by owning `scenePath` and prune each scene against only its nodes |
| Values from the level's instance override the referenced scene silently | No override path is added; the referenced scene's values remain authoritative, consistent with TD-34 |

## 7. Acceptance & Validation

- [x] AC1 `GEN-NESTED-PREVIEW`: proof test passes — validate:
  `cd plugin && npx vitest run src/scene/generator-instances.test.ts`.
- [x] AC2 `GEN-NESTED-PREVIEW`: a level that instances a generator scene auto-runs or reads
  the cache, uses the referenced scene's non-default values, and exposes the preview —
  validate: `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] AC3 `COMP-ATOMIC`: nested generator nodes are absent from the editable drawer/export
  path and the level's serialized document is unchanged — validate: scene-editor integration
  test.
- [x] AC4 `GEN-CACHE-PRUNE`: cache pruning is invoked for each owning scene — validate:
  `cd plugin && npx vitest run src/scene/generator-runtime.test.ts`.
- [x] AC5: no regressions — validate: `npm test`, `npm run typecheck`, `npm run build`.
- [x] AC6: the reported reproduction no longer occurs — validated by the scene-editor
  integration test: the referenced scene's stored values reach the host and its generated
  preview is published instead of leaving the baked mesh as the only render source.

## 8. Questions & Decisions

- [x] Q1 Should nested generator values be editable per instance? → No; scene instances are
  atomic and TD-34 already rejects per-instance generator overrides. Only previews and run
  status are derived from the referenced scene.
- [x] Q2 Where should nested bakes be cached? → Under the referenced scene's
  `.tenon/generators/<scene>/` tree, because that scene owns the values and the cache key.
- [x] Q3 Approve this fix plan? → Approved 2026-12-04; implemented and verified.
