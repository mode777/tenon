# Change: scene loading indicator
Status: synced
Created: 2026-12-04

## 1. Proposal

Opening a scene or level currently leaves the frame blank while the shell handshake, scene
read, and whole-workspace scan run. Once the editor mounts, workspace GLBs load behind
wireframe placeholder boxes and generator nodes run through the sandboxed host with status
visible only if the Generators drawer is open. On a large workspace or a remote host this
looks like a frozen editor.

This change adds two feedback surfaces:

- an opening-scene screen with a spinner and the current boot phase, shown from the first
  script render until the editor is ready;
- a compact viewport indicator while GLB assets are loading or generator nodes are queued
  or running, clearing when every load settles.

Both are display-only. They do not block editing after boot, change the document, enter
history, or add a shell permission.

## 2. Goals & Non-Goals

- **Goals:**
  - Show a loading screen while a scene/level frame reads its document and workspace.
  - Show the boot phase: connecting, reading the scene, and loading workspace resources.
  - Show a viewport spinner and the number of assets loading.
  - Show a viewport spinner and the number of generators queued/running, including nodes
    reached through scene instances.
  - Clear each indicator when its work settles, including failures.
  - Keep the overlay non-interactive and keep boot errors readable.
- **Non-Goals:**
  - A determinate progress bar, byte counts, or a total asset count before all entities mount.
  - Minimum display times or artificial delay; fast work may never visibly paint the overlay.
  - Loading indicators for project/schema editors, the hierarchy panel refresh, or shell tabs;
    the hierarchy panel already has a boot screen.
  - A generator log, a new host protocol, cancellation, or consent changes.
  - Blocking the viewport, dirty state, history, save behavior, or authoring data.

## 3. Added / Changed / Removed Requirements

### Added

- `SCENE-BOOT-LOADING` — Opening a scene shows progress.
  When a scene or level frame starts, the system shall show a loading screen with a spinner,
  the frame name when known, and the current boot phase until the editor is ready or the
  frame reports a boot error.
  Why: reading a scene and scanning the whole workspace can take long enough that an empty
  frame looks broken.
  Fit: opening a large workspace shows the loading screen through the scene read and
  workspace scan, then the editor; a malformed scene replaces it with the existing error
  screen.
- `SCENE-VIEWPORT-LOADING` — Viewport resource work is visible.
  While the scene viewport is loading workspace GLB assets or generator nodes are queued or
  running, the system shall show a non-blocking viewport indicator naming the active work
  and its count, and shall remove it when every asset load and generator run has settled.
  Why: placeholder meshes and auto-run generators otherwise give no sign of progress, and
  the Generators drawer is closed by default.
  Fit: a pending asset shows "Loading 1 asset…"; a queued/running generator shows a
  generator count, including one owned by an instanced scene; both clear on success or
  failure without blocking viewport interaction.

### Changed

- None.

### Removed

- None.

## 4. Architecture Changes

- **Scene boot:** add a DOM boot-screen helper used by `plugin/src/scene/main.tsx` before the
  editor mounts. It renders an escaped, `role="status"` screen with the Tenon mark, spinner,
  and phase text; the existing error screen stays the failure path. Decision: plain DOM
  rather than a React root — why: it must render before the scene document and workspace are
  read, and the editor root is created only after both; alternative: an async boot React
  component (rejected: more lifecycle and test surface for a static screen).
- **Viewport activity:** extend `SceneViewportProps` with an optional
  `onAssetActivity(path, loading)` callback. `AssetModel` reports begin/settle for the shared
  GLB load promise and passes the event through the existing `EntityNode` tree; no new
  context or module-global state is needed. Decision: report from the viewport frame — why:
  only that frame knows when a GLB is parsed; alternative: a global asset-load store
  (rejected: hidden cross-document state and harder test isolation).
- **Editor overlay:** `SceneEditor` tracks active asset paths by count and derives active
  generator nodes from `useGeneratorRuntime` statuses for all resolved nodes, nested scenes
  included. It renders a pointer-transparent status element over the viewport. The existing
  validation/generator error surfaces remain the failure feedback; the overlay never
  serializes or commits.
- **Docs:** `docs/scene-editor-ui.md` describes the boot screen and viewport activity
  indicator; README's status mentions opening/viewport loading feedback. No schema, protocol,
  shell, or host change.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| The overlay flashes for fast cache hits | Accept it; do not delay real feedback or add artificial minimum times |
| Many entities share one GLB | Count distinct active asset paths, not entity instances |
| A nested generator is hidden from the drawer | Count all resolved nodes for the overlay; keep the drawer and pill behavior unchanged |
| A failed asset or generator leaves the spinner forever | Report settle in a `finally` path; failed assets keep the red placeholder and generator errors keep their existing status |
| The overlay steals viewport clicks | `pointer-events: none` on the status element |
| The boot screen shows stale HTML before React | Clear the container immediately before `createRoot` |
| Loading state enters authoring data or history | Keep it in frame-local React state and DOM only; assert save text and dirty state in tests |

## 6. Acceptance Criteria & Validation

- [x] AC1 `SCENE-BOOT-LOADING`: the boot helper renders a spinner, eyebrow, title, message,
  and escaped path with a live status role; `main.tsx` shows it before the scene read and
  updates the phase before the workspace load — validate:
  `cd plugin && npx vitest run src/scene/boot-screen.test.ts` and diff review of
  `src/scene/main.tsx`.
- [x] AC2 `SCENE-VIEWPORT-LOADING`: asset begin/settle events show and clear "Loading N
  assets…" counts — validate:
  `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] AC3 `SCENE-VIEWPORT-LOADING`: queued/running generator nodes show a generator count,
  including nested nodes, and clear when the run settles — validate: the same SceneEditor
  test file.
- [x] AC4 Display-only behavior: toggling loading states does not dirty or change the saved
  document, and the indicator is pointer-transparent — validate: SceneEditor test assertions
  and CSS diff review.
- [x] AC5 Docs: `docs/scene-editor-ui.md` and README describe the loading behavior — validate:
  diff review and `git diff --check`.
- [x] AC6 Quality gate: `npm test`, `npm run typecheck`, and `npm run build` pass — validate:
  the commands and their output.

## 7. Questions & Decisions

- [x] Q1 What counts as "loading a scene"? → Both the frame's scene/workspace read and the
  viewport's asset/generator work. Why: the request names assets and generators, and the
  frame read is the first blank period.
- [x] Q2 Blocking or non-blocking? → Blocking only during boot before the editor exists;
  a non-interactive overlay once the editor is mounted so authoring stays usable. Why:
  editing the scene while a generator runs is existing supported behavior.
- [x] Q3 Count assets by entity or by path? → Distinct active paths. Why: many entities share
  one cached GLB and the user cares about distinct files loading.
- [x] Q4 Include generators owned by instanced scenes? → Yes. Why: those nodes run on open
  and their internals are read-only, so the drawer cannot show them but the viewport still
  waits for them.
- [x] Q5 Add a minimum display time? → No. Why: it delays the editor and hides fast cache
  hits; the indicator is cheap and may not paint for a microtask.
- [x] Q6 Approval to proceed? → The user requested this in this session; `nsx-auto` may
  proceed on the recorded assumptions. This is not a new milestone, format, or shell
  change.

## 8. Implementation Plan

- [x] T1 Add the scene boot-screen helper, tests, boot styles, and the phased `main.tsx` boot.
  Files: `plugin/src/scene/boot-screen.ts`, `plugin/src/scene/boot-screen.test.ts`,
  `plugin/src/scene/main.tsx`, `plugin/src/scene/scene.css` — verify:
  `cd plugin && npx vitest run src/scene/boot-screen.test.ts`.
- [x] T2 Thread `onAssetActivity` through the viewport asset render tree and report GLB
  begin/settle from `AssetModel`. Files: `plugin/src/scene/Viewport.tsx`,
  `plugin/src/scene/SceneEditor.tsx` — verify: `npm run typecheck`.
- [x] T3 Track active assets and all generator statuses in `SceneEditor`, render the
  viewport loading indicator, and cover asset, generator, nested, and display-only cases.
  Files: `plugin/src/scene/SceneEditor.tsx`, `plugin/src/scene/scene.css`,
  `plugin/src/scene/SceneEditor.test.tsx` — verify:
  `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] T4 Update `docs/scene-editor-ui.md` and README. Files: `docs/scene-editor-ui.md`,
  `README.md` — verify: diff review and `git diff --check`.
- [x] T5 Run the full ship gate. Files: none — verify: `npm test`, `npm run typecheck`,
  `npm run build`.
