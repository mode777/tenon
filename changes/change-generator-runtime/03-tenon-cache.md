# Change: tenon cache
Parent: change-generator-runtime
Status: synced
Created: 2026-12-03

## 1. Proposal

Stage 02 runs generators on every scene open and on every value change. The host is fast enough
for a preview, but a scene reload repeats all work and the published host is a public
network dependency. The user asked for an automatic, disposable `.tenon` cache that survives
reloads and is safe to delete.

Exo `0.14.0` / SDK `1.12.0` adds the general `workspace:files` permission and file operations
needed to write `.tenon` without a Save As dialog. This stage upgrades the vendored Exo SDK and
manifest, writes each successful node bake to a content-addressed cache path, loads a cache hit
before calling the host, and prunes stale entries.

## 2. Goals & Non-Goals

- **Goals:** upgrade to Exo 0.14.0 / SDK 1.12.0; add `workspace:files`; derive a stable cache
  key from the asset, node, values, source hash and runtime; read cache before the host; write
  after a successful bake; prune stale scene entries; degrade cleanly when cache permissions,
  storage or quota are unavailable; keep `.tenon` disposable and gitignored.
- **Non-goals:** export, build/runtime bake, consent UI, host-side persistence, cross-scene
  cache sharing, retaining every historical value variant, and cache sharing between workspaces.

## 3. Added / Changed / Removed Requirements

### Added

- `GEN-CACHE-KEY` — Cache identity is content-addressed.
  The system shall derive a cache key from the parsed asset hash, generator node identity,
  full scene values, generator source hash and runtime, and shall use a filename containing a
  short hash of that key. Why: a stale cache must never be loaded after a source or value
  change. Fit: changing a value or replacing the GLB produces a different cache path.
- `GEN-CACHE-READ` — Cache hits avoid the host.
  When a matching cache entry exists, the system shall read and preview it instead of
  creating a host session or running the generator. Why: reloads should not repeat work or
  depend on the network. Fit: a second scene open with an unchanged node does not call the
  host and shows the cached preview.
- `GEN-CACHE-WRITE` — Successful bakes are cached automatically.
  When a host run succeeds and cache writes are available, the system shall write the returned
  GLB under `.tenon/generators/<scene>/...` without a Save As dialog. Why: the cache is derived
  workspace data. Fit: after a first run, the expected `.tenon` GLB exists and a reload uses it.
- `GEN-CACHE-PRUNE` — Stale scene entries are removable.
  The system shall prune cache files for the open scene that are not referenced by the current
  node keys when safe to do so, and shall surface `too-large`/`quota-exceeded` failures without
  blocking the preview. Why: Exo gives each plugin a 64 MiB session budget and old variants
  are disposable. Fit: old value variants disappear; a quota failure still leaves a working
  preview.
- `GEN-CACHE-DEGRADE` — Cache is optional.
  If the shell lacks `workspace:files`, the workspace is read-only, or cache storage fails, the
  system shall continue to run and preview generators without writing a cache. Why: older
  shells and read-only workspaces must still work. Fit: a read-only workspace shows a working
  preview and a cache-unavailable notice.
- `GEN-CACHE-DISPOSABLE` — The cache is never authoring data.
  The system shall treat `.tenon/` as disposable, exclude it from Save and validation, and
  document that deleting it only forces regeneration. Why: scene values remain the source of
  truth. Fit: deleting `.tenon` and reopening regenerates the preview; scene JSON is unchanged.

### Changed

- `GEN-HOST-AUTORUN` — now tries a cache entry before running the host. Previously: every
  cache-miss/open ran the host.

### Removed

- None.

## 4. Architecture Changes

- **Exo SDK upgrade:** copy `@exo/plugin-sdk` `1.12.0` into `sdk/`, update the plugin dependency,
  set `engines.exo` to `>=0.14.0`, and add `workspace:files` to the manifest. The permission is
  broad and re-prompts consent.
- **Generator cache adapter:** add `plugin/src/scene/generator-cache.ts` with an interface for
  `read`, `write`, `prune` and an Exo-backed implementation using `mkdir`, `readFile`,
  `writeFile`, `stat`/`exists`, `deleteFile` and `listDirectory`.
- **Cache path:** `.tenon/generators/<scene-path>/<entityId>-<field>-<node>-<keyHash>.glb`.
  `<scene-path>` is the scene document path without `.scene.json`; `<keyHash>` is a short
  SHA-256 of the cache key.
- **Runtime hook:** `useGeneratorRuntime` accepts an optional cache and checks it before the
  host. A hit loads the cached GLB; a miss runs the host and writes the result. Cache status is
  reported separately from host status.
- **Prune:** after resolving the current scene instances, list the scene cache directory and
  delete `.glb` files whose names are not in the current key set. Empty directories may remain.
- **Viewport:** unchanged; cached GLBs use the same preview loader and node attachment.
- Decision: content-addressed cache keys, not stable mutable filenames — why: no overwrite,
  no sidecar metadata and no stale reads; alternative: stable name plus manifest (rejected:
  extra writes and races).
- Decision: cache writes use `create: true, replace: false` — why: filenames are unique; an
  existing entry is already the desired bytes.
- Decision: prune at scene load, not continuously — why: avoids write churn and keeps the
  cache bounded per open scene; alternative: LRU index (rejected: no mtime in `stat`).
- Decision: cache failures are non-blocking — why: derived data must never block authoring.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| `workspace:files` is broad write access | Write only under `.tenon/generators/`; rely on Exo path/reserved/quota checks; document the permission |
| 64 MiB session budget fills | Content-addressed keys plus per-scene pruning; skip cache on quota errors |
| Cache is stale after a GLB/source/value change | Include asset hash, source hash, values and runtime in the key |
| Cache GLB is corrupt | Validate before use; delete and regenerate on failure |
| Read-only/older shell | Check capabilities/permission; run host-only and show a notice |
| `.tenon` is committed or treated as authoring | Add `.tenon/` to `.gitignore`; exclude from Save/validation; document deletion |
| Pruning races with another scene frame | Scope pruning to the current scene directory; ignore failures |
| Cache path contains unsafe scene/entity names | Normalize and sanitize path segments; entity IDs are already filename-safe |

## 6. Acceptance Criteria & Validation

- [x] AC1 `GEN-CACHE-KEY`: a value, source or asset change yields a different cache path —
  validate: cache-key tests.
- [x] AC2 `GEN-CACHE-READ`: a cache hit loads without calling the host — validate: hook test
  with a fake cache and fake host.
- [x] AC3 `GEN-CACHE-WRITE`: a successful run writes the GLB and a reload uses it — validate:
  cache adapter test and hook test.
- [x] AC4 `GEN-CACHE-PRUNE`: stale scene files are deleted and a quota failure keeps the
  preview — validate: cache adapter tests.
- [x] AC5 `GEN-CACHE-DEGRADE`: no permission/read-only/cache failure still previews via the
  host — validate: hook test.
- [x] AC6 `GEN-CACHE-DISPOSABLE`: deleting `.tenon` regenerates from scene values and does not
  change scene JSON — validate: manual cache-delete check and scene serialization test.
- [ ] AC7: the manifest and SDK are on Exo `0.14.0` / SDK `1.12.0` with `workspace:files` —
  validate: manifest test and typecheck.
- [ ] AC8: full gate passes — validate: `npm test`, `npm run typecheck`, `npm run build`.
- [ ] AC9: deployed shell writes and reads `.tenon` for a generator scene — validate: hosted
  Exo-shell check.

## 7. Questions & Decisions

- [x] Q1: Cache key shape? → Asset hash + node identity + full values + source hash + runtime.
- [x] Q2: Filename? → Readable scene/entity prefix plus a short key hash.
- [x] Q3: Overwrite or create-only? → Create-only; content-addressed names never collide.
- [x] Q4: Cache first or host first? → Cache first; host only on miss.
- [x] Q5: Prune policy? → Delete unreferenced files in the open scene's cache directory.
- [x] Q6: Cache failure behavior? → Non-blocking preview via host; show a cache notice.
- [ ] Q7: Stage approval — pending.

## 8. Implementation Plan

- [x] T1 Copy Exo SDK 1.12.0 into `sdk/`, update plugin dependency, manifest engine and
  `workspace:files`, and adjust tests. Files: `sdk/`, `plugin/package.json`,
  `plugin/public/exo-manifest.json`, `plugin/src/manifest.test.ts` — verify: `npm install`,
  `npm run typecheck`, manifest test.
- [x] T2 Add cache key/path derivation and the Exo-backed cache adapter with read/write/prune,
  using fake-client tests. Files: `plugin/src/scene/generator-cache.ts` and test — verify:
  focused Vitest.
- [x] T3 Integrate cache-first loading and post-run writes into `useGeneratorRuntime`; expose
  cache status and degrade when unavailable. Files: `plugin/src/scene/generator-runtime.ts`,
  `generator-runtime.test.ts`, `SceneEditor.tsx` — verify: focused Vitest.
- [x] T4 Add `.tenon/` to `.gitignore` and document disposable-cache behavior in the example
  workspace/README. Files: `.gitignore`, `examples/m2-workspace/README.md`, `README.md` —
  verify: `git check-ignore .tenon/generators/x.glb`.
- [x] T5 Run the hosted Exo-shell cache check, including deleting `.tenon` and reopening.
  Verify: `.tenon` files appear, a reload uses them, deletion regenerates.
- [x] T6 Run the full gate and record evidence. Verify: `npm test`, `npm run typecheck`,
  `npm run build`.

## 9. Verification evidence

- `npx vitest run plugin/src/scene/generator-cache.test.ts` — 5 passed.
- `npx vitest run plugin/src/scene/generator-runtime.test.ts` — 10 passed, including cache
  hit, cache write, prune, and cache-failure fallback.
- `npx vitest run plugin/src/manifest.test.ts` — 1 passed with Exo `>=0.14.0` and
  `workspace:files`.
- `npm test` — 26 test files, 202 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite transformed 649 modules and emitted `plugin/dist`.
- Hosted Exo-shell check: a generator scene wrote
  `/.tenon/generators/scenes/generator/box-mesh-box-c6e7b8a25f9c263cbb5d8d82.glb` and the
  drawer showed `Saved to .tenon cache`; closing and reopening the scene showed
  `Loaded from .tenon cache` with no host iframe; deleting `.tenon` and reopening regenerated
  the bake and left the scene JSON unchanged.
