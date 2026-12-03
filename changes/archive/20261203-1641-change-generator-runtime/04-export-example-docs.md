# Change: export, example, docs
Parent: change-generator-runtime
Status: synced
Created: 2026-12-03

## 1. Proposal

Stages 01–03 made a generator-enabled GLB the asset, stored its values in the scene, ran it
through the host, and cached the bake. The remaining gaps are user-facing persistence and
design consistency:

- a cached/generated node GLB cannot yet become a normal asset;
- the example workspace has no generator-enabled asset;
- the design docs still describe the superseded `generators/<name>/generator.json` model and
  a separate generator editor.

This stage adds non-parametric export, a generator-enabled example, and replaces the old
generator model across the design authority. It does not implement the CLI bake or runtime.

## 2. Goals & Non-Goals

- **Goals:** export a ready node GLB as a non-parametric `assets/` file through the shell New
  File dialog; ship a generator-enabled GLB and scene values in the example workspace; replace
  TD-11 with TD-34 and update every repeated rule in `AGENTS.md`, `docs/`, and `README.md`.
- **Non-goals:** whole-asset multi-node GLB merging, build/runtime bake, lightmaps, generator
  code authoring, and a generator editor.

## 3. Added / Changed / Removed Requirements

### Added

- `GEN-EXPORT` — A ready node bake can become a normal asset.
  When a generator node has a current ready preview or cache entry, the system shall let the
  user export its validated GLB through the shell New File dialog as a new `assets/` file.
  Why: a generated mesh must be usable without the generator or host.
  Fit: the exported file has no `TENON_generator` extension and can be placed as an
  `assetRef`.
- `GEN-EXAMPLE` — The example workspace demonstrates the runtime.
  The M2 example workspace shall include a generator-enabled GLB, a scene entity with full
  values, and documentation of preview, cache, and export.
  Why: the M4 generator path needs a concrete, runnable demo.
  Fit: the example validates; opening the level shows a generator node and `READY`.
- `GEN-DOCS` — The design authority describes the GLB-only model.
  The design docs shall describe generator-enabled GLBs, scene values, host preview, cache,
  export, and build/runtime handoff, and shall no longer present `generators/<name>/generator.json`
  or a generator editor as current. Why: docs are design authority and must not contradict the
  implementation.
  Fit: targeted grep finds no current old-model references outside the superseded TD-11 note.

### Changed

- `GEN-CACHE-DISPOSABLE` — now also documents export as the way a generated result becomes a
  normal asset. Previously: cache deletion/regeneration only.

### Removed

- The generator editor and `generators/` definition model are removed from the current design
  (TD-11 is marked superseded by TD-34). No implemented code is removed because neither
  existed.

## 4. Architecture Changes

- **Export:** the scene frame passes the preview/cache GLB bytes to `requestNewFile`; the shell
  owns the dialog and write. The exported GLB is the host output, already non-parametric.
  Export is per node; whole-asset assembly is out of scope.
- **Example:** add `assets/generated-box.glb` and a `generated_box_1` entity to the level with
  full values; update the example README and the example workspace test.
- **Docs:** add TD-34 and mark TD-11 superseded; update TD-02/TD-03/TD-12/TD-15/TD-26/TD-32,
  `editor-concept.md`, `roadmap.md` M4, `AGENTS.md`, `README.md`, and the schema/scene UI notes.
- Decision: export the host/cache GLB as-is — why: the extension is not required in the output
  and the host output is already validated; alternative: merge the whole asset (rejected:
  multi-node assembly is unnecessary for the first export).
- Decision: keep one example generator GLB — why: a box generator proves params, preview,
  cache, and export without adding a generator-authoring workflow.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Export is attempted before a bake | Disable until `ready`; show a notice when no preview exists |
| Exported GLB still carries the extension | Host output is validated/non-parametric; add a test/inspection |
| `requestNewFile` needs user activation | Export is a user click in the scene frame; the shell dialog owns the write |
| Example adds a network-dependent demo | Document the host; baked fallback remains usable offline |
| Docs drift across repeated rules | Update every copy and grep for the old model |
| Whole-asset export expectation | Document per-node export; multi-node assembly deferred |

## 6. Acceptance Criteria & Validation

- [x] AC1 `GEN-EXPORT`: export is disabled until ready; clicking writes bytes through
  `requestNewFile` with an `assets/` directory and `.glb` name — validate: drawer/frame tests.
- [ ] AC2: the exported bytes are the host/cache GLB and contain no `TENON_generator` node
  extension — validate: runtime/export test or byte inspection.
- [x] AC3 `GEN-EXAMPLE`: the example validates and ships the generator GLB and full scene
  values — validate: `example-workspace.test.ts`.
- [x] AC4 `GEN-DOCS`: no current old-model generator editor or `generators/<name>` definition
  remains; TD-11 is superseded by TD-34 — validate: targeted grep and doc review.
- [ ] AC5: full gate passes — validate: `npm test`, `npm run typecheck`, `npm run build`.
- [ ] AC6: deployed shell exports a generated node through the New File dialog — validate:
  hosted Exo-shell check.

## 7. Questions & Decisions

- [x] Q1: Export per node or whole asset? → Per node; the cache/host output is one node.
- [x] Q2: Does export write back to the source GLB? → No; a new non-parametric `assets/` file.
- [x] Q3: Export without a cache entry? → Allowed when a current in-memory preview exists.
- [x] Q4: Keep the old TD-11 text? → Yes, marked superseded; IDs stay stable.
- [x] Q5: Stage approval — approved; docs and export are in scope.

## 8. Implementation Plan

- [x] T1 Add export bytes to previews and the Export GLB action to the drawer/frame using
  `requestNewFile`. Files: `generator-preview.ts`, `generator-runtime.ts`,
  `GeneratorDrawer.tsx`, `SceneEditor.tsx` and tests — verify: focused Vitest.
- [x] T2 Add the generator-enabled example GLB, scene values, README, and workspace test.
  Files: `examples/m2-workspace/`, `example-workspace.test.ts` — verify: focused Vitest.
- [x] T3 Replace the generator model in the design docs and mark TD-11 superseded. Files:
  `docs/`, `AGENTS.md`, `README.md` — verify: targeted grep and review.
- [x] T4 Run the hosted Exo-shell export check through the New File dialog. Verify: file exists
  in the fake workspace and parses as a GLB without `TENON_generator`.
- [x] T5 Run the full gate and record evidence. Verify: `npm test`, `npm run typecheck`,
  `npm run build`.

## 9. Verification evidence

- `npx vitest run plugin/src/scene/GeneratorDrawer.test.tsx` — 4 passed.
- `npx vitest run plugin/src/scene/SceneEditor.test.tsx` — 13 passed, including export bytes
  through `requestNewFile`.
- `npx vitest run plugin/src/core/example-workspace.test.ts` — 5 passed; the example ships
  and parses `assets/generated-box.glb`.
- `npm test` — 26 test files, 204 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite transformed 649 modules and emitted `plugin/dist`.
- Hosted Exo-shell export check: the Export GLB dialog created `/assets/exported-box.glb`;
  the file was 2004 bytes and its JSON chunk contained no `TENON_generator` extension.
- Design-doc grep: the only current old-model references are the explicit superseded TD-11
  note and the new "no generator editor" statements.
