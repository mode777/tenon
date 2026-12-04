# Project memory

Recurring, project-wide lessons only. Not a session log.

- Derived scene content that instances contribute (assets, generator previews) must be
  resolved through scene references with `reachableScenes`; authoring surfaces must still stop
  at the atomic instance boundary. Evidence: `plugin/src/core/scene.ts` (`reachableScenes`),
  `changes/archive/20261204-1304-bugfix-nested-scene-generators.md`.
- Exo's top menus are `vscode-context-menu` custom elements with shadow-DOM items. Clicking the
  menu item host does not invoke the command; automated shell checks must click the item's
  inner `a` (or use keyboard navigation). Evidence: hosted-shell undo/redo check against Exo
  0.13.0, 2026-11-28; the Edit menu opened but the host click was a no-op, while the shadow
  anchor invoked Undo.
- jsdom/Testing Library drag events do not deliver pointer coordinates or a usable `DragEvent`.
  For hierarchy drag tests, dispatch a `MouseEvent` of the drag type with `clientY`, attach
  `dataTransfer` with `Object.defineProperty`, and pass it through `fireEvent`. Evidence:
  `plugin/src/scene/panels/HierarchyPanel.test.tsx` (`fireDrag`); without it, `clientY` read as
  `undefined` and every drop resolved to the row-middle parent zone.
- The viewport has two GLB load paths: `loadAsset` for workspace assets and
  `loadGeneratorPreview` for host/cache bakes. Renderer setup such as
  `castShadow`/`receiveShadow` must be applied in both because preview meshes replace the baked
  children. Evidence: `plugin/src/scene/Viewport.tsx` (`loadAsset`),
  `plugin/src/scene/generator-preview.ts` (`loadGeneratorPreview`),
  `changes/archive/20261204-1434-bugfix-generator-preview-shadows.md`.
- `.scene-viewport-wrap > div` is forced to 100% height for the React Three Fiber canvas.
  Viewport overlays must use another element such as `<section>` (and usually
  `pointer-events: none`), or they stretch over the whole canvas. Evidence:
  `plugin/src/scene/scene.css`, the loading indicator in
  `plugin/src/scene/SceneEditor.tsx`.
