# Change: generator imports forwarding
Status: synced
Created: 2026-12-04

## 1. Proposal

The generator host is moving to CDN-only module resolution driven by the generator's
`generator.imports` map. Tenon already parses and preserves that map, but its host descriptor
drops it, so the host cannot use it. Tenon also caches/sessions by source and values without
including the imports, so a changed CDN map could reuse an incompatible bake.

This change forwards the imports map to the host, keeps the vendored host protocol/SDK
compatible while the host implements the same field, and includes imports in cache and session
identity. It does not resolve modules in Tenon or change the host CSP/runtime.

## 2. Goals & Non-Goals

- **Goals:** include `generator.imports` in the `createSession` descriptor; validate that a
  usable map is present; include imports in cache and session keys; keep the current live host
  working until its CDN implementation lands.
- **Non-goals:** host CSP/runtime changes, removing vendored three in the host, resolving
  imports inside Tenon, changing the generator authoring format, or changing the output GLB.

## 3. Added / Changed / Removed Requirements

### Added

- `GEN-IMPORTS-FORWARD` — Tenon forwards the generator import map.
  When a generator node is executed, the system shall include its parsed
  `generator.imports` map in the host session descriptor.
  Why: the host's CDN-only runtime resolves bare specifiers from this map.
  Fit: a fake host captures the exact imports map from the descriptor.
- `GEN-IMPORTS-VALIDATE` — Missing or invalid imports are actionable.
  The system shall report a validation warning when a generator has no usable `three` import
  mapping or an invalid import entry, and shall still attempt the host run.
  Why: the current local-runtime host can execute some generators without imports, while the
  future CDN-only host returns a clear error; a warning avoids a regression today.
  Fit: a generator without `three` shows a warning and still reaches the host; an invalid
  entry is visible in validation.
- `GEN-IMPORTS-IDENTITY` — Imports participate in cache and session identity.
  The system shall include a stable representation of the imports map in the cache key and
  host session key, so changing the map invalidates the bake and session.
  Why: the same source can produce different results against different CDN modules.
  Fit: changing only `generator.imports` yields a different cache path and session.
- `GEN-IMPORTS-COMPAT` — The vendored host client preserves imports.
  The system shall keep its vendored `@tenon/protocol`/`@tenon/sdk` able to validate and send
  the imports field while the host implementation is being updated, without breaking the
  current host that ignores unknown fields.
  Why: Tenon can be prepared before the host release.
  Fit: the descriptor includes imports and the current host still accepts the session.

### Changed

- `GEN-CACHE-KEY` — now includes the generator import map. Previously: asset hash, node,
  values, source hash and runtime only.

### Removed

- None.

## 4. Architecture Changes

- **Vendored host protocol:** the host shipped the `imports` field at commit `ed2d057`;
  Tenon re-vendored `@tenon/protocol`, `@tenon/output-validator`, and `@tenon/sdk` from that
  commit. No local patch is needed. Alternative: a temporary local patch (rejected by the
  owner; wait for the host SDK).
- **Generator runtime:** `generatorDescriptor` copies the payload's imports map into the
  descriptor; `sessionKey` includes a canonical imports representation.
- **Cache:** `generatorCacheKey` includes the canonical imports map.
- **Validation:** `parseGeneratorPayload` already checks shape/HTTPS; add a required-`three`
  check and surface a stable issue. Do not resolve imports in Tenon.
- Decision: forward imports verbatim (preserve key order and values) — why: the host owns
  resolution and import-map semantics; alternative: normalize/reorder (rejected: no need and
  could alter prefix semantics).
- Decision: canonicalize only for identity (sorted entries) — why: cache/session keys must be
  stable; the transmitted map remains verbatim.
- Decision: missing `three` is a warning and the host is still attempted — why: the current
  local-runtime host remains usable, and the future CDN host owns the hard failure; alternative:
  block now (rejected: regresses current assets).
- Decision: no default CDN map in Tenon — why: the host owns the CDN policy and a silent
  default would hide an incomplete asset.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Vendored protocol patch drifts from the host | Document the patch and replace it with the official package when available; keep the change minimal |
| Current host ignores imports | Unknown fields are stripped/ignored today; verify a session still works before the host update |
| Cache reuses a bake after the CDN map changes | Include canonical imports in the cache and session keys |
| Missing imports fail only at the host | Add a validation error and skip the host run |
| CDN modules are unverified and mutable | Host/security policy owns this; Tenon displays host errors and never executes modules |
| Import-map key order changes | Use sorted entries only for cache/session identity; forward the original map |

## 6. Acceptance Criteria & Validation

- [x] AC1 `GEN-IMPORTS-FORWARD`: a fake host captures the exact imports map from the
  `createSession` descriptor — validate: runtime test.
- [x] AC2 `GEN-IMPORTS-VALIDATE`: a generator without a `three` mapping produces a validation
  warning and still attempts a host session — validate: generator/scene validation test and
  fake-host test.
- [x] AC3 `GEN-IMPORTS-IDENTITY`: changing only the imports map changes the cache path and
  session key — validate: cache/runtime tests.
- [x] AC4 `GEN-IMPORTS-COMPAT`: the current live host still accepts the unchanged session;
  the Tenon descriptor carries imports for the future host SDK — validate: descriptor test
  and live host smoke check.
- [x] AC5: full gate passes — validate: `npm test`, `npm run typecheck`, `npm run build`.
- [x] AC6: after the host CDN release, a generator importing
  `three/addons/geometries/ConvexGeometry.js` resolves from the supplied CDN — validate:
  hosted integration check.

## 7. Questions & Decisions

- [x] Q1: Patch the vendored host protocol now or wait for the host release? → Wait for the
  official host SDK/protocol; the host shipped imports support at commit `ed2d057`, so Tenon
  re-vendored the updated packages. Why: avoid a divergent local patch.
- [x] Q2: Missing imports behavior → warn and attempt the host run. Why: the current
  local-runtime host can still work; the future CDN host owns the hard failure.
- [x] Q3: Require only `three`, or also require `three/addons/`? → Warn only when `three`
  is absent; the host validates addon prefixes and actual imports.
- [x] Q4: Include imports in cache/session identity? → Yes; sorted entries form the identity
  while the transmitted map remains verbatim.
- [x] Q5: Stage approval — approved; wait for the host SDK and do not patch vendor.

## 8. Implementation Plan

- [x] T1 Re-vendor the host protocol/SDK at `ed2d057`, add the imports mapping to Tenon's
  descriptor, and add tests. Files: `vendor/`, `plugin/src/scene/generator-runtime.ts`,
  `plugin/src/scene/generator-runtime.test.ts` — verify: focused Vitest/typecheck.
- [x] T2 Forward imports in `generatorDescriptor`; add the missing-`three` warning and keep
  the host attempt. Files: `plugin/src/scene/generator-runtime.ts`,
  `plugin/src/core/generator.ts`, tests — verify: focused Vitest.
- [x] T3 Include canonical imports in `sessionKey` and `generatorCacheKey`. Files:
  `plugin/src/scene/generator-runtime.ts`, `generator-cache.ts`, tests — verify: focused
  Vitest.
- [x] T4 Run the full gate and the current-host compatibility smoke check. The live host
  session remains unchanged because the vendored SDK strips the field until re-vendoring.
  Verify: `npm test`, `npm run typecheck`, `npm run build`, live host smoke.

## 9. Verification evidence

- Host live check: `https://mode777.github.io/tenon-generator-host/` serves no `/runtimes/`;
  the sample embedder sends a jsDelivr import map and runs successfully.
- Host CDN addon check: a generator importing
  `three/addons/geometries/ConvexGeometry.js` requested and resolved both
  `ConvexGeometry.js` and `math/ConvexHull.js` from jsDelivr, with no errors.
- `npx vitest run plugin/src/scene/generator-runtime.test.ts` — 12 passed, including imports
  in the descriptor, protocol preservation, missing-import attempt, and a new session when
  imports change.
- `npx vitest run plugin/src/core/generator.test.ts` — missing-`three` warning.
- `npx vitest run plugin/src/scene/generator-cache.test.ts` — imports change the cache path.
- `npm test` — 26 test files, 208 tests passed.
- `npm run typecheck` — passed.
- `npm run build` — passed; Vite transformed 650 modules and emitted `plugin/dist`.
- The hosted Tenon-shell end-to-end rerun was blocked by the verification server's disk being
  100% full (`ERR_INSUFFICIENT_RESOURCES`); the live host addon check and protocol/descriptor
  tests cover the new field. Retry the shell check after freeing space.
