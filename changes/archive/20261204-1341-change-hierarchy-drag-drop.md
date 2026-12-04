# Change: hierarchy drag-drop
Status: synced
Created: 2026-12-04

## 1. Proposal

The Hierarchy & Assets panel renders the scene tree, but its rows only support click
selection. Authors cannot reorder siblings or change a parent without leaving the tree:
reparenting requires the Inspector's Parent select, and sibling order cannot be edited at all.

This change makes hierarchy rows directly draggable in the style of Godot's Scene dock:
dropping between rows reorders siblings, dropping on a row parents the dragged entity and its
subtree, and dropping on the root or the empty area below the tree unparents to the scene root.
Every drop remains one typed panel command applied through the scene editor's reducer and
history.

The request names the "inspector", but the only node tree is the Hierarchy & Assets panel; the
Inspector shows the selected entity's fields. The change targets the hierarchy tree and leaves
the Inspector's existing Parent select in place as an accessible fallback.

## 2. Goals & Non-Goals

- **Goals:**
  - Reorder siblings by dragging a row between sibling rows.
  - Reparent a row by dropping it on another entity, including the scene root.
  - Unparent to the scene root by dropping on the root row or the empty tree area.
  - Move the dragged entity's whole subtree and keep its local transform.
  - Show Godot-like insertion lines for reordering and a target highlight for parenting.
  - Reject invalid targets: the root, itself, its descendants, and slot-less scene instances.
  - Apply one undoable editor command per drop and keep the panel a command sender.
- **Non-goals:**
  - Multi-selection drag, cross-frame drag/drop, or dragging from the viewport/library.
  - Automatic promotion, slot, or property rewrites after a move; validation reports broken
    references.
  - Preserving world placement across a reparent; local transforms remain authoritative.
  - A slot picker on drop; like the Inspector Parent select, a scene-instance parent uses its
    first declared slot.
  - Collapsible tree rows, keyboard reordering, or touch drag-and-drop.
  - Any scene-format field, schema change, shell protocol change, or build/runtime change.

## 3. Added / Changed / Removed Requirements

### Added

- `SCENE-HIERARCHY-DRAG-REORDER` — Drag between siblings to reorder.
  When the user drops a non-root hierarchy row between sibling rows in a writable scene, the
  scene editor shall move the dragged entity and its subtree to that sibling position under
  the same parent.
  Why: sibling order is authoring data and should be editable without hand-editing JSON.
  Fit: dropping A between B and C yields the sibling order B, A, C and is one undoable edit.
- `SCENE-HIERARCHY-DRAG-REPARENT` — Drag on a row to parent, on empty space to unparent.
  When the user drops a non-root hierarchy row on another entity, the scene editor shall
  reparent the dragged entity and its subtree under that entity; when the user drops it on the
  scene root row or the empty tree area, the editor shall reparent it to the scene root as the
  last child.
  Why: direct hierarchy manipulation is the expected Godot-like workflow and complements the
  Inspector.
  Fit: dropping a child on another entity changes its `parent`; dropping it below the tree
  moves it to the root; dropping on a scene instance requires one of its declared slots.
- `SCENE-HIERARCHY-DRAG-FEEDBACK` — Dragging shows valid targets only.
  While a writable hierarchy row is dragged, the panel shall show an insertion line before or
  after the hovered row for sibling positions and a target highlight for parenting, and shall
  provide no drop action for the root, the dragged entity, its descendants, or a scene instance
  with no declared slots.
  Why: drag-and-drop needs unambiguous feedback and must not create cycles or invalid
  attachments.
  Fit: hovering an invalid target shows no indicator and dropping it sends no command.
- `SCENE-HIERARCHY-DRAG-HISTORY` — One drop is one editor edit.
  The hierarchy panel shall send one `move-entity` command per drop to the active scene/level
  editor; the editor shall apply it through its reducer and document history, select the moved
  entity, and remain the only writer.
  Why: panel edits must be undoable and must not bypass dirty, save, or conflict handling.
  Fit: one undo restores the previous parent and sibling order; the panel never serializes or
  saves the document.
- `SCENE-ENTITY-ORDER` — Entity array order is sibling display order.
  The scene format shall treat the order of the `entities` array as the sibling order shown in
  the hierarchy and carried into the runtime flat list; moving an entity shall reorder only
  that entity and its subtree entries, without changing transforms, props, promotions, slots,
  or other entities.
  Why: reordering needs a stable meaning without adding a format field.
  Fit: after a move the serialized entity block is reordered, every other field is byte-equal,
  and the viewport transform is unchanged.

### Changed

- None.

### Removed

- None.

## 4. Architecture Changes

- **Core scene model:** add `moveEntity(scene, id, parentId, options)` to validate a root
  move, missing parent, self/descendant cycle, and an anchor that is not a direct child of the
  target parent; remove the dragged subtree's array block, update `parent`, and insert the
  block before/after the anchor or at the end. Reordering in the same parent preserves `slot`;
  a parent change clears a stale slot unless the caller supplies one. A same-position move
  returns the input document so history is not dirtied. Decision: move the subtree block, not
  just the parent entry — why: keeps serialized entities grouped like the visible tree and
  avoids scattered children; alternative: move only one array entry (rejected: the file becomes
  harder to read without changing tree semantics).
- **Scene command:** add
  `{ type: 'move-entity'; entityId; parentId; beforeId?; afterId? }`. The reducer resolves the
  slot rule for a scene-instance parent from the validation context, uses the first declared
  slot like `set-entity-parent`, selects the moved entity, and returns the same document for a
  no-op. Decision: target-anchored insertion (`beforeId`/`afterId`) instead of a numeric index
  — why: a stale panel snapshot cannot silently insert at the wrong sibling; alternative:
  index-based (rejected: races and unclear failures).
- **Hierarchy panel:** add drag state and HTML drag handlers to rows; a pure helper resolves
  pointer zones (top/bottom quarter reorders, middle parents), validates targets with
  `entitySubtree` and `slotNamesForInstance`, and builds the command. The tree container is the
  drop target for "move to root and append". Read-only workspaces set no `draggable` rows and
  ignore drops. Decision: in-panel HTML drag-and-drop, not pointer tracking or shell DnD — why:
  no cross-frame protocol is needed and Chromium is the supported shell target; alternative:
  pointer events (rejected: more code and no native drag image).
- **Editor bridge:** no protocol shape change; `SceneCommand` is already validated as a typed
  record and forwarded to `applySceneCommand`. No new Exo permission or SDK version.
- **Docs:** TD-07 records entity array order as sibling/runtime-list order and move semantics;
  TD-31 records drag moves as panel commands; `docs/scene-editor-ui.md`, `docs/roadmap.md`
  M2, and README's status describe the interaction.

## 5. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| A reparent changes world placement because local transforms are kept | Document that local transforms are authoritative, matching the Inspector's Parent select; do not silently recompute transforms |
| Users accidentally parent when they meant to reorder | Use a wide insertion band on row edges with a line, and a distinct target highlight only in the middle |
| A drop creates a hierarchy cycle | Validate targets in the panel and re-check in `moveEntity`; never send a command for the dragged subtree |
| A promotion or slot anchor becomes invalid after reparenting | Leave authoring data untouched and surface the existing validation errors; no automatic rewrites |
| A scene-instance parent has no slots | Reject the drop with no indicator; the Inspector keeps its existing explanatory warning |
| The panel snapshot is stale when the drop arrives | Commands carry entity and anchor IDs, not indices; the editor validates against its current document |
| Dropping the root or moving a row by itself corrupts the scene | Root rows are not draggable; self and descendant anchors are rejected |
| Reordering produces a dirty file with no visible change | Same-position moves return the input document without a history entry |
| Dragging changes the runtime entity list order | Document order as presentation/list order only; it has no transform or behavior semantics |

## 6. Acceptance Criteria & Validation

- [x] AC1 `SCENE-HIERARCHY-DRAG-REORDER`: dropping between sibling rows changes the serialized
  entity order and preserves transforms, props, and slots — validate: core and command tests;
  `cd plugin && npx vitest run src/core/scene.test.ts src/scene/scene-commands.test.ts`.
- [x] AC2 `SCENE-HIERARCHY-DRAG-REPARENT`: dropping on an entity changes `parent`; dropping on
  the root row or empty tree area appends under the root; a scene-instance parent uses its
  first slot and a slot-less instance rejects the drop — validate: command and panel tests.
- [x] AC3 `SCENE-HIERARCHY-DRAG-FEEDBACK`: reorder/parent zones produce distinct indicators and
  invalid targets send no command — validate: drag helper and hierarchy panel tests.
- [x] AC4 `SCENE-HIERARCHY-DRAG-HISTORY`: one drop is one undoable editor edit and selects the
  moved entity — validate: scene editor integration test with a panel command and Undo.
- [x] AC5 `SCENE-ENTITY-ORDER`: the serialized array order follows the drop while every other
  entity field is unchanged; a same-position move is not dirty — validate: core tests.
- [x] AC6 Read-only behavior: rows are not draggable and no move command is sent — validate:
  hierarchy panel test.
- [x] AC7 Docs: TD-07, TD-31, scene-editor-ui, roadmap M2, and README describe drag ordering,
  reparenting, and local-transform behavior — validate: diff review.
- [x] AC8 Quality gate: `npm test`, `npm run typecheck`, and `npm run build` pass — validate:
  the commands and their output.

## 7. Questions & Decisions

- [x] Q1 Which surface is the node tree? → The Hierarchy & Assets panel. Why: it is the only
  node tree; the Inspector shows one selected entity and has no rows to reorder.
- [x] Q2 What are the drop zones? → Row top/bottom quarters reorder before/after; the row middle
  parents; the root row and empty tree area move to the root as last child. Why: this mirrors
  Godot's Scene dock and keeps both operations in one gesture.
- [x] Q3 Preserve world transform on reparent? → No; keep the local transform. Why: the scene
  stores local transforms and the Inspector Parent select already behaves this way; preserving
  world placement would introduce a new transform computation on every move.
- [x] Q4 What does entity array order mean? → Sibling display order and the runtime flat list
  order; no transform, ownership, or behavior semantics. Why: the array already drives
  `directChildren` and `expandScene`, and a separate order field would change the format.
- [x] Q5 Which slot is used when parenting onto a scene instance? → The instance's first
  declared slot, matching `set-entity-parent`. Why: consistent with the Inspector; the existing
  Slot select lets the author change it.
- [x] Q6 Does the change need a new shell protocol or Exo version? → No. Why: drag events stay
  inside the hierarchy panel and the existing command channel already carries typed commands.
- [x] Q7 Approval to proceed? → The user requested this feature in this session and `nsx-auto`
  may proceed on the recorded safe assumptions; this is not a new milestone or a format change.

## 8. Implementation Plan

- [x] T1 Add `moveEntity` to the core with subtree-block moves, anchor validation, slot
  preservation/clearing, and same-position no-ops. Files: `plugin/src/core/scene.ts`,
  `plugin/src/core/scene.test.ts` — verify:
  `cd plugin && npx vitest run src/core/scene.test.ts`.
- [x] T2 Add the `move-entity` command, scene-instance slot resolution, selection, and reducer
  tests. Files: `plugin/src/scene/scene-commands.ts`,
  `plugin/src/scene/scene-commands.test.ts` — verify:
  `cd plugin && npx vitest run src/scene/scene-commands.test.ts`.
- [x] T3 Add a pure hierarchy drag helper for pointer zones, target validity, and command
  construction. Files: `plugin/src/scene/panels/hierarchy-drag.ts`,
  `plugin/src/scene/panels/hierarchy-drag.test.ts` — verify:
  `cd plugin && npx vitest run src/scene/panels/hierarchy-drag.test.ts`.
- [x] T4 Add draggable hierarchy rows, insertion/target indicators, root/blank drop handling,
  drag hints, read-only suppression, and panel interaction tests. Files:
  `plugin/src/scene/panels/HierarchyPanel.tsx`, `plugin/src/scene/scene.css`,
  `plugin/src/scene/panels/HierarchyPanel.test.tsx` — verify:
  `cd plugin && npx vitest run src/scene/panels/HierarchyPanel.test.tsx`.
- [x] T5 Prove the editor path: an emitted `move-entity` panel command changes saved order and
  one Undo restores it and the dragged selection. Files:
  `plugin/src/scene/SceneEditor.test.tsx` (and `panel-bridge.test.tsx` if the command channel
  needs coverage) — verify: `cd plugin && npx vitest run src/scene/SceneEditor.test.tsx`.
- [x] T6 Update TD-07, TD-31, `docs/scene-editor-ui.md`'s layout/editing behavior,
  `docs/editor-concept.md`, `docs/roadmap.md` M2, and README status. Files:
  `docs/technical-decisions.md`, `docs/scene-editor-ui.md`, `docs/editor-concept.md`,
  `docs/roadmap.md`, `README.md` — verify: diff review and `git diff --check`.
- [x] T7 Run the full ship gate and the M2 demo paths. Files: none — verify: `npm test`,
  `npm run typecheck`, `npm run build`.
