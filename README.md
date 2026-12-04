# Tenon

**Compose worlds from entities.**

Tenon is a browser-based, schema-driven 3D entity and scene editor. It keeps authoring data separate from engine-specific runtime builds.

The authoring pipeline defines entities, composes them into reusable scenes, and produces a baked runtime world. Game behavior lives in engine classes; the editor stays generic and data-only.

The editor is designed as one Exo editor plugin. The plugin contributes a separate visual editor for each authoring format — project, schema, and scene/level — while the Exo shell owns the workspace, tabs, dirty state, saves, consent, and theme. Generator-enabled GLBs are assets; the scene editor's Generators drawer edits their values, previews the host bake, and caches it under `.tenon/`.

M1 implements the schema editor: a Tenon project hub panel, the **New Schema** command, and a dedicated frame for definitions, composition, fields, enums, events, imports, and validation.

M2 implements the project and scene editors: the `project.json` import map and project-wide validation, the **New Scene** action, and a three.js scene/level editor with entity placement, transforms, shell-hosted Hierarchy & Assets/Inspector/Inspection panels, draggable hierarchy ordering and reparenting, scene instances, promotions, slots, and runtime expansion.

## Live editor

- Exo shell: <https://mode777.github.io/exo-editor/>
- Tenon plugin manifest: <https://mode777.github.io/tenon/exo-manifest.json>
- M1 schema workspace: [`examples/m1-workspace`](examples/m1-workspace/README.md)
- M2 scene workspace: [`examples/m2-workspace`](examples/m2-workspace/README.md)
- Requires Exo shell **0.11.0+**. The 0.11.0 floor is for automatic scene companion panels; the panels use Exo 0.10.0's active-editor context, and New Schema/New Scene use Exo 0.8.0's command-scoped activation. Shell menu and palette Undo/Redo require Exo **0.13.0+**; the frame controls and shortcuts remain the fallback. The vendored SDK is **1.11.0**.
- Browser support follows the Exo shell: desktop Chromium is the supported plugin-host target, Firefox and Safari plugin-host support are unverified, and mobile is out of scope. The scene viewport requires WebGL.

Open either demo workspace folder in the Exo shell, approve the Tenon consent prompt, and open `project.json`, a schema, or a scene/level document.

## Local development

```bash
npm install
npm run dev          # plugin dev server on http://localhost:5175
npm test             # schema, project, scene, panel, and bridge tests
npm run typecheck
npm run build        # production plugin in plugin/dist
```

Point a workspace's `exo.json` at `http://localhost:5175/exo-manifest.json` while the dev server is running. The deployed plugin is built from `plugin/` and served at `/tenon/` by GitHub Pages.

## Documents

- [Editor concept](docs/editor-concept.md) — how Tenon works, the format editors, and how entities and scenes are created.
- [Schema editor UI](docs/schema-editor-ui.md) — the M1 schema editor layout, interactions, and MVP scope.
- [Project and scene editors](docs/scene-editor-ui.md) — the M2 project import map, scene/level editor, shell Inspector/Inspection panels, promotions, slots, and debug expansion.
- [Technical decisions](docs/technical-decisions.md) — the data model, formats, pipeline, editor stack, and Exo plugin boundary.
- [Roadmap](docs/roadmap.md) — MVP-driven milestones with demos and acceptance criteria.
- [basic3d schema reference](docs/basic3d.schema.json) — the builtin core schema shipped with the Tenon plugin and engine.
- [Baseline specs](specs/project.md) — current project scope, requirements, stack, and architecture.

## Agent skills

- [Create Exo plugin](.agents/skills/create-exo-plugin/SKILL.md) — vendored skill for building, testing, and hosting the editor plugin.
- [Nanospec](.agents/skills/nanospec/README.md) — repo-local baseline specs and change workflow.

## Status

M1, M2, M3, and the M4 generator runtime are implemented. The plugin ships a project hub, New Schema and New Scene commands, the schema editor, the project import-map editor with project-wide validation, and the scene/level editor with a three.js viewport, shell-hosted Hierarchy & Assets/Inspector/Inspection panels, entity and scene palettes, asset browser, draggable hierarchy ordering and reparenting, scene instances, direct-child field and event promotions, slots, attachments, undo/redo, and save/conflict handling. Opening a scene shows a boot screen, and the viewport reports GLB asset loads and generator runs with a non-blocking status chip. The scene editor includes a runtime event harness and a Generators drawer: bind host-visible events by name, emit payload-less and typed-payload events, inspect the in-memory event log, read and validate `TENON_generator` GLBs, edit per-node parameter maps, run generators through the sandboxed TENON host, and cache node bakes under the disposable `.tenon/` folder. All three document editors share one per-document snapshot history with selection restoration, edit-boundary commits, frame controls, and Exo shell undo/redo intents; dirty follows the saved text. The scene panels follow the active editor through Exo's active-editor context and a plugin-local snapshot/command bridge; the manifest requires Exo 0.14.0+ for companion panels and general workspace file operations. The design docs remain the source of truth for the later generator export, lightmap, and runtime-build milestones.

## Repository layout

```text
tenon/
├─ .agents/
│  └─ skills/
│     ├─ create-exo-plugin/
│     │  └─ SKILL.md
│     └─ nanospec/           # baseline/change workflow metadata
│        └─ README.md
├─ .github/
│  └─ workflows/
│     └─ deploy.yml
├─ AGENTS.md
├─ README.md
├─ package.json
├─ package-lock.json
├─ examples/
│  ├─ m1-workspace/
│  └─ m2-workspace/
├─ sdk/                    # vendored @exo/plugin-sdk 1.12.0
├─ vendor/                 # pinned TENON Generator Host SDK
├─ plugin/                 # Tenon Exo plugin
│  ├─ public/exo-manifest.json
│  ├─ src/controller.ts
│  ├─ src/core/
│  ├─ src/project/         # project hub panel
│  ├─ src/project-editor/  # project.json editor
│  ├─ src/schema/          # schema editor
│  ├─ src/scene/           # scene/level editor, viewport, panel bridge, generator runtime and cache
│  ├─ src/scene/panels/    # Hierarchy/Inspector/Inspection view frames
│  ├─ editors/
│  │  ├─ project.html
│  │  ├─ schema.html
│  │  └─ scene.html
│  ├─ plugin.html
│  └─ views/
│     ├─ project.html
│     ├─ hierarchy.html
│     ├─ inspector.html
│     └─ inspection.html
├─ specs/                    # current baseline (nanospec)
│  ├─ project.md
│  ├─ tech-stack.md
│  ├─ memory.md
│  ├─ requirements/
│  └─ architecture/
├─ changes/                  # active and archived change plans
│  ├─ README.md
│  └─ archive/
└─ docs/
   ├─ editor-concept.md
   ├─ schema-editor-ui.md
   ├─ scene-editor-ui.md
   ├─ technical-decisions.md
   ├─ roadmap.md
   └─ basic3d.schema.json
```
