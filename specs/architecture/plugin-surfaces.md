# Module: Plugin surfaces

Purpose: the Exo-facing registration, format frames, shell panels, and scene panel bridge.
| Code: `plugin/src/controller.ts`, `plugin/src/*/`, `plugin/public/exo-manifest.json`

## Responsibilities

- Register the manifest-declared file editors, panels, and commands with the Exo shell.
- Mount one frame per open document with format-specific UI, local state, and undo/redo.
- Read the open document through the SDK; report dirty; answer shell save requests; handle
  save conflicts, external changes, read-only workspaces, and theme changes.
- Host the project hub panel, which lists project documents and invokes the shell file
  creation dialog for New Schema and New Scene.
- Run the scene Hierarchy & Assets, Inspector, and Inspection panels as singleton view frames
  that follow the active scene/level editor and exchange snapshots, commands, and intents
  over `local/tenon.scene`.
- Degrade explicitly when an optional shell capability is absent.

## Interface

- **Manifest contributions:** `project.json`, `schemas/*.schema.json`,
  `scenes/*.scene.json`, and `levels/*.scene.json` file editors; `tenon.project` primary
  panel; `tenon.scene.hierarchy` primary panel; `tenon.scene.inspector` secondary panel;
  `tenon.scene.inspection` bottom panel; `tenon.new-schema` and `tenon.new-scene` commands.
  (`plugin/public/exo-manifest.json`)
- **Controller:** `registration.register(...)`, `registerPanel(...)`, `registerCommand(...)`,
  then `complete()`. The inspection panel registers conditionally when the shell supports the
  bottom panel. (`plugin/src/controller.ts`)
- **Editor frame:** `connectBrowserPlugin()` in editor mode; `readFile`, `setDirty`,
  `onSaveRequest`, `onSaveResult`, `onUndoRequest`, `onRedoRequest`, `onFileChanged`,
  `onDispose`, `requestSave`, `followTheme`. (`plugin/src/*/main.tsx`,
  `plugin/src/*Editor.tsx`)
- **Panel frame:** `connectBrowserPlugin()` in view mode; `view.activeEditor`,
  `editor/active`, `subscribeLocal`/`publishLocal`, `readFile`/`listDirectory`,
  `requestPanel`. (`plugin/src/scene/panels/`)
- **Scene bridge:** `ScenePanelSnapshot` carries `revision`, `path`, `doc`, `selection`,
  `canWrite`, `levelMode`, and optional `validationIssues`. `SceneCommand` carries typed
  document edits; `SceneEditorIntent` carries undo/redo/save/set-mode/refresh actions.
  Messages are validated and targeted by editor instance ID.
  (`plugin/src/scene/scene-panel-protocol.ts`)

## Relevant details

- **Per-format frames.** The project, schema, and scene/level editors are separate HTML
  frames. The schema and project editors are DOM-only; the scene editor adds three.js.
  Generator-enabled GLBs are assets, not a separate editor format.
  (`plugin/editors/`, `plugin/public/exo-manifest.json`)
- **Shell ownership.** The frame does not recreate tabs, breadcrumbs, Save, dirty indicators,
  consent, or theme. It owns only its document surface. (`../AGENTS.md`, TD-26)
- **Save path.** `onSaveRequest` returns the open document's serialized text; the shell
  writes it. A save result updates the saved baseline; a conflict leaves the buffer and tab
  dirty. The frame never receives a file handle. (`plugin/src/*Editor.tsx`, TD-26)
- **Undo/redo path.** Every frame owns a `useDocumentHistory` stack and uses
  `useShellHistory` to apply Exo's id-less undo/redo intents to it. Frame controls and
  Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, and Ctrl/Cmd+Y cover a focused iframe; the shell path covers
  the menu, palette, and hidden handlers. Read-only frames ignore intents and disable the
  controls. (`plugin/src/core/history.ts`, `plugin/src/core/useShellHistory.ts`, TD-32)
- **New files.** The project hub calls `requestNewFile` during a live command invocation,
  then `openFile`. The shell owns the dialog, path, and write. (`plugin/src/project/main.tsx`)
- **Panel lifecycle.** Scene panels are singleton view frames. The scene/level editor binds
  the primary Hierarchy & Assets, secondary Inspector, and bottom Inspection panels as
  companions; the shell reveals/hides them as the active surface changes and owns companion
  visibility. The primary sidebar shows one view at a time. (`plugin/public/exo-manifest.json`,
  TD-31)
- **Panel bridge.** The editor publishes serialized snapshots and `editor-online`; panels
  request snapshots by editor instance ID and send commands/intents with request IDs. The
  editor applies document commands through the same reducer as its own controls and handles
  intents for undo/redo/save/mode/refresh, so undo, dirty state, conflict handling, and Save
  stay in the editor. Snapshots include the editor's validation issues so panels show
  generator asset issues parsed by the frame. (`plugin/src/scene/useScenePanelBridge.ts`,
  `plugin/src/scene/panels/useScenePanel.ts`)
- **Hierarchy drag moves.** The hierarchy panel turns a drop into one `move-entity` command:
  row edges reorder siblings, the row middle parents, and the root row or empty tree area
  appends to the scene root. Target validation rejects the dragged subtree and slot-less
  instances before a command is sent; read-only workspaces disable dragging. The editor
  remains the writer and owns the history entry and moved-entity selection.
  (`plugin/src/scene/panels/hierarchy-drag.ts`, `plugin/src/scene/panels/HierarchyPanel.tsx`,
  `plugin/src/scene/scene-commands.ts`, TD-07, TD-31)
- **Runtime harness.** The scene/level frame owns the event harness drawer, in-memory
  bindings, event log, and transient transform overrides. It lists the document's public
  events and, in level mode, scene-instance public surfaces. The viewport applies overrides
  only while rendering. Nothing enters the document, history, or save path.
  (`plugin/src/scene/runtime-harness.ts`, `plugin/src/scene/RuntimeHarness.tsx`, TD-33)
- **Generator asset loading.** The scene and project editors read referenced `.glb` assets
  through binary `readFile`, parse `TENON_generator` payloads, and feed the parsed map into
  validation. The scene editor scans the open document and its reachable scene references;
  the project editor scans every workspace scene. The scene frame includes generator issues
  in the snapshot; the Inspection panel renders the snapshot issues instead of re-reading
  assets. (`plugin/src/core/generator-assets.ts`, `plugin/src/core/scene.ts`,
  `plugin/src/scene/SceneEditor.tsx`, `plugin/src/project-editor/ProjectEditor.tsx`,
  `feature-generators.md`)
- **Loading feedback.** The scene frame renders a DOM boot screen with the current phase while
  it reads the scene and workspace, before the editor root exists. After mount, the viewport
  reports each active GLB path to the editor and the editor counts generator nodes in
  `queued`/`running` states across all resolved instances. A pointer-transparent viewport
  indicator shows both counts and clears as work settles; it is display-only and never enters
  the document or history. (`plugin/src/scene/boot-screen.ts`, `plugin/src/scene/Viewport.tsx`,
  `plugin/src/scene/SceneEditor.tsx`, `feature-scene-authoring.md`)
- **Generator runtime.** The scene frame owns the host client, sessions, run queue, cache, and
  preview objects. It resolves nodes from the open document and its reachable scene
  references, using each owning scene's values; previews are keyed by owning scene and entity
  so instance internals can preview without exposing edits. A `Generators` toolbar drawer
  shows descriptor controls and status for the selected open-document entity only. Selecting
  an enum value that matches a `parameters.presets` key applies the preset's valid partial
  values and preserves unmentioned controls; reset clears the node override and restores the
  baked payload values. Auto-run and value changes read a content-addressed `.tenon` entry
  first; on a miss they use the vendored host SDK and write the cache, pruning per owning
  scene. The descriptor includes the generator's CDN import map; the host resolves modules.
  The returned GLB is attached under the matching generator node in the viewport, including
  inside a scene instance. Cache failures degrade to host-only preview. A ready
  open-document node's Export GLB action passes the cached/host bytes to `requestNewFile`; the
  shell owns the dialog and write. (`plugin/src/scene/generator-runtime.ts`,
  `generator-instances.ts`, `generator-cache.ts`, `plugin/src/scene/GeneratorDrawer.tsx`,
  `plugin/src/scene/SceneEditor.tsx`, `plugin/src/scene/Viewport.tsx`)
- **At-most-once local events.** Panels request a fresh snapshot on mount and when the active
  editor changes; they never assume every intermediate snapshot arrived. A panel shows an
  empty state when no Tenon scene/level editor is active. (TD-31)
- **Capability degradation.** Missing directory listing means manual path entry or read-only
  browsing; missing file picker disables Open…; missing file creation disables New
  Schema/Scene; missing theme events leaves the initial theme applied. (`plugin/src/`,
  TD-26)
- **Project hub scope.** The hub is the only project-level shell panel. Scene panels are
  document-scoped and follow the active scene/level editor. Hierarchy & Assets is a primary
  scene panel, so it shares the primary sidebar with the project hub and cannot be visible at
  the same time. (`../AGENTS.md`, TD-31)

## Dependencies

- **Uses:** Exo plugin SDK 1.12.0, vendored `@tenon/sdk` 0.0.0 (host commit `ed2d057`),
  browser DOM, React, three.js/R3F for the scene viewport, and the core model.
- **Used by:** the Exo shell; no other Tenon module.

## Decisions

| Decision | Why | Source |
|---|---|---|
| One plugin with per-format frame editors | One consent, shared schema/validation, format-specific UI | TD-26, TD-27 |
| Shell owns workspace, save, dirty, consent, and theme | Keeps the plugin untrusted and avoids duplicate chrome | TD-26 |
| Scene Hierarchy & Assets/Inspector/Inspection are shell panels, not frame iframes | Frees viewport space and lets panels follow the active editor | TD-31 |
| Panel edits are commands/intents to the editor | The editor remains the only writer and owns undo/conflict/save state | TD-31 |
| Every frame owns its history; the shell only sends undo/redo intents | History stays with the document and buffer; older shells keep frame controls | TD-32 |
| Primary panel for the project hub; primary/secondary/bottom for scene panels | Matches project-level vs document-level scope and Exo panel locations; the primary sidebar shows one view | TD-26, TD-31 |
| Hierarchy & Assets and the library share one primary panel | The primary sidebar cannot show two views at once; the tree and library belong together | TD-31 |
