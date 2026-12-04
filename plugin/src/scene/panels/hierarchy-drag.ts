import {
  entityById,
  entityIsSceneInstance,
  entitySubtree,
  slotNamesForInstance,
  type SceneDocument,
  type SceneValidationContext,
} from '../../core/scene'
import type { SceneCommand } from '../scene-commands'

export type HierarchyDropTarget =
  | { kind: 'inside'; entityId: string }
  | { kind: 'before'; entityId: string }
  | { kind: 'after'; entityId: string }
  | { kind: 'root' }

type MoveEntityCommand = Extract<SceneCommand, { type: 'move-entity' }>

/**
 * A row's top and bottom quarters reorder next to it; the middle parents under
 * it. The root row always means "inside the root".
 */
export function hierarchyDropZone(ratio: number): 'before' | 'inside' | 'after' {
  if (ratio < 0.25) return 'before'
  if (ratio > 0.75) return 'after'
  return 'inside'
}

export function hierarchyDropTarget(
  scene: SceneDocument,
  entityId: string,
  ratio: number,
): HierarchyDropTarget {
  if (entityId === scene.root) return { kind: 'inside', entityId }
  return { kind: hierarchyDropZone(ratio), entityId }
}

export function canDropHierarchyEntity(
  scene: SceneDocument,
  context: SceneValidationContext,
  draggedId: string,
  target: HierarchyDropTarget,
): boolean {
  if (draggedId === scene.root) return false
  const dragged = entityById(scene, draggedId)
  if (!dragged) return false
  if (target.kind === 'root') return true
  const targetEntity = entityById(scene, target.entityId)
  if (!targetEntity) return false
  if (entitySubtree(scene, draggedId).some((entity) => entity.id === target.entityId)) {
    return false
  }
  if (target.kind === 'inside') {
    if (!entityIsSceneInstance(targetEntity)) return true
    if (dragged.parent === targetEntity.id) return true
    return slotNamesForInstance(scene, targetEntity, context).length > 0
  }
  if (target.entityId === scene.root) return false
  const parent = targetEntity.parent ? entityById(scene, targetEntity.parent) : undefined
  if (!parent) return false
  if (entityIsSceneInstance(parent) && dragged.parent !== parent.id) {
    return slotNamesForInstance(scene, parent, context).length > 0
  }
  return true
}

export function hierarchyDropCommand(
  scene: SceneDocument,
  context: SceneValidationContext,
  draggedId: string,
  target: HierarchyDropTarget,
): MoveEntityCommand | null {
  if (!canDropHierarchyEntity(scene, context, draggedId, target)) return null
  if (target.kind === 'root') {
    return { type: 'move-entity', entityId: draggedId, parentId: scene.root }
  }
  const targetEntity = entityById(scene, target.entityId)
  if (!targetEntity) return null
  if (target.kind === 'inside') {
    return { type: 'move-entity', entityId: draggedId, parentId: targetEntity.id }
  }
  if (!targetEntity.parent) return null
  return {
    type: 'move-entity',
    entityId: draggedId,
    parentId: targetEntity.parent,
    ...(target.kind === 'before'
      ? { beforeId: targetEntity.id }
      : { afterId: targetEntity.id }),
  }
}
