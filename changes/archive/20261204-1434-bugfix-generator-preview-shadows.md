# Bugfix: generator preview shadows

Status: synced
Created: 2026-12-04

## 1. Symptom

- Observed: a generator-enabled (parametric) GLB renders the generated result from the host or
  `.tenon` cache, but its meshes neither cast nor receive shadows. The same GLB's baked fallback
  and ordinary workspace GLB assets do cast and receive shadows.
- Expected: a generated preview renders with the same viewport shadow behavior as any other GLB
  asset mesh. Source: user bug report, 2026-12-04; parity with the normal asset path in
  `plugin/src/scene/Viewport.tsx:99-104`.
- Reproduce: open a scene containing a generator-enabled asset (for example the M2 workspace
  train), wait for the node status to become ready, and compare its shadow with a neighboring
  ordinary GLB asset. The parametric mesh sits on the ground without casting a shadow and does
  not darken where a shadow falls across it.

## 2. Root Cause

`loadGeneratorPreview` parses the host/cache GLB and clones its root without enabling shadows
(`plugin/src/scene/generator-preview.ts:26-31`). `GLTFLoader` leaves `castShadow` and
`receiveShadow` at `false`. `applyGeneratorPreviews` then removes the baked children and inserts
that clone (`plugin/src/scene/generator-preview.ts:49-54`), replacing the baked meshes that had
been configured by `loadAsset` (`plugin/src/scene/Viewport.tsx:99-104`). The Canvas enables
shadow maps (`plugin/src/scene/Viewport.tsx:707`), but a mesh with both flags off is excluded
from casting and receiving.

Evidence: the failing proof test below; `loadGeneratorPreview` is the source of every preview
object (`plugin/src/scene/generator-runtime.ts:401`, `:416`). Same cause elsewhere: none found;
normal assets use the shadow-enabled `loadAsset` path, and the other `GLTFLoader` uses are tests.

## 3. Proof

- Test: `plugin/src/scene/generator-preview.test.ts` › `enables shadow casting and receiving on
  attached preview meshes like other assets` — run:
  `cd plugin && npx vitest run src/scene/generator-preview.test.ts`
- Failure before fix:

```text
AssertionError: expected false to be true // Object.is equality

- Expected
+ Received

- true
+ false

 ❯ src/scene/generator-preview.test.ts:46:31
```

- [x] Confirmed red for the stated root cause

## 4. Fix Plan

- [x] T1 Enable `castShadow` and `receiveShadow` on every `THREE.Mesh` while loading a generator
  preview, mirroring `loadAsset`. Keep the preview GLB bytes untouched so cache and export are
  unaffected. Keep the proof test as the regression test for loading plus attachment. Files:
  `plugin/src/scene/generator-preview.ts`, `plugin/src/scene/generator-preview.test.ts` —
  verify: `cd plugin && npx vitest run src/scene/generator-preview.test.ts`.
- [x] T2 Run the full ship gate and confirm normal assets, the baked fallback, and the
  parametric preview keep their current behavior. Files: none — verify: `npm test`,
  `npm run typecheck`, `npm run build`, plus the M2 workspace check in a hosted editor.
  Verified 2026-12-04: full gate passed; the deployed plugin in an Exo 0.14.0 shell showed
  both the generated box and a normal cube casting shadows on the ground, and changing the
  generated box's Width from 1 to 4 re-baked it with `READY` and updated its shadow.

## 5. Spec Impact

- Added: `SCENE-ASSET-SHADOWS` — When the scene viewport renders a workspace GLB asset or a
  generator preview attached to a generator node, the system shall enable shadow casting and
  receiving on its meshes.
  Why: parametric and non-parametric assets need the same depth cues in the editor.
  Fit: meshes from both load paths have `castShadow` and `receiveShadow` enabled and take part
  in the viewport's shadow map.
- Architecture: none; preview loading simply mirrors normal asset loading. Alternative
  considered and rejected: configure flags only inside `applyGeneratorPreviews`, because every
  future preview source would have to repeat the setup.

## 6. Risks & Regressions

| Risk | Mitigation |
|---|---|
| Generated transparent or unlit meshes now cast solid shadows | Match normal GLB asset behavior; no per-asset shadow control exists in this pipeline, so parity is the intended rule |
| The fix mutates the preview object stored in runtime state | Set the flags on the parsed object before it is published, exactly as `loadAsset` does for source assets |
| Larger generated meshes increase shadow-map cost | Same rendering class as normal assets; no new shadow type or light is added |

## 7. Acceptance & Validation

- [x] AC1: The proof test passes — validate:
  `cd plugin && npx vitest run src/scene/generator-preview.test.ts`.
  Verified 2026-12-04: 3 passed.
- [x] AC2: No regressions — validate: `npm test`, `npm run typecheck`, `npm run build`.
  Verified 2026-12-04: 27 files / 234 tests passed; typecheck passed; Vite build passed.
- [x] AC3: The reported reproduction no longer occurs — validate: in a hosted editor, the M2
  generator preview casts and receives shadows while its baked fallback and ordinary assets are
  unchanged.
  Verified 2026-12-04 against deployed commit `11974df`: Exo 0.14.0 shell, deployed Tenon
  plugin, chrome-headless-shell 131 with SwiftShader. A level with a normal cube, generator
  box, ground, and directional light showed both meshes casting shadows; the Generators
  drawer reported `READY`; changing Width from 1 to 4 re-baked and saved to `.tenon` cache
  while the widened box and its shadow updated. No page errors; only existing sandbox and
  three.js deprecation warnings.

## 8. Questions & Decisions

- [x] Q1: Should parametric previews follow the existing policy rather than add a per-asset
  shadow setting? → Yes; the normal GLB path always enables both flags, and the report asks for
  parity. Why: no schema or authoring field controls viewport shadows today.
- [x] Q2: Approve this fix plan? → Approved 2026-12-04; ready for implementation.
