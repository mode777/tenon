import { describe, expect, it } from 'vitest'
import {
  canDropHierarchyEntity,
  hierarchyDropCommand,
  hierarchyDropTarget,
  hierarchyDropZone,
} from './hierarchy-drag'
import { contextFor, levelScene, trainScene, workspace } from './panel-test-fixtures'

describe('hierarchy drag', () => {
  it('resolves reorder and parent zones from the pointer position', () => {
    expect(hierarchyDropZone(0.1)).toBe('before')
    expect(hierarchyDropZone(0.5)).toBe('inside')
    expect(hierarchyDropZone(0.9)).toBe('after')

    const scene = levelScene()
    expect(hierarchyDropTarget(scene, 'root', 0.1)).toEqual({ kind: 'inside', entityId: 'root' })
    expect(hierarchyDropTarget(scene, 'door_1', 0.1)).toEqual({
      kind: 'before',
      entityId: 'door_1',
    })
    expect(hierarchyDropTarget(scene, 'door_1', 0.5)).toEqual({
      kind: 'inside',
      entityId: 'door_1',
    })
    expect(hierarchyDropTarget(scene, 'door_1', 0.9)).toEqual({
      kind: 'after',
      entityId: 'door_1',
    })
  })

  it('builds reorder, parent, and root commands for valid targets', () => {
    const scene = levelScene()
    const context = contextFor(scene)

    expect(
      hierarchyDropCommand(scene, context, 'door_1', {
        kind: 'before',
        entityId: 'train_1',
      }),
    ).toEqual({
      type: 'move-entity',
      entityId: 'door_1',
      parentId: 'root',
      beforeId: 'train_1',
    })
    expect(
      hierarchyDropCommand(scene, context, 'door_1', {
        kind: 'after',
        entityId: 'train_1',
      }),
    ).toEqual({
      type: 'move-entity',
      entityId: 'door_1',
      parentId: 'root',
      afterId: 'train_1',
    })
    expect(
      hierarchyDropCommand(scene, context, 'door_1', {
        kind: 'inside',
        entityId: 'train_1',
      }),
    ).toEqual({
      type: 'move-entity',
      entityId: 'door_1',
      parentId: 'train_1',
    })
    expect(hierarchyDropCommand(scene, context, 'door_1', { kind: 'root' })).toEqual({
      type: 'move-entity',
      entityId: 'door_1',
      parentId: 'root',
    })
  })

  it('rejects the root, the dragged subtree, and slot-less instances', () => {
    const scene = levelScene()
    const context = contextFor(scene)
    expect(
      canDropHierarchyEntity(scene, context, 'root', {
        kind: 'inside',
        entityId: 'door_1',
      }),
    ).toBe(false)
    expect(
      canDropHierarchyEntity(scene, context, 'door_1', {
        kind: 'inside',
        entityId: 'door_panel',
      }),
    ).toBe(false)
    expect(
      canDropHierarchyEntity(scene, context, 'door_1', {
        kind: 'inside',
        entityId: 'door_1',
      }),
    ).toBe(false)
    expect(
      hierarchyDropCommand(scene, context, 'door_1', {
        kind: 'before',
        entityId: 'root',
      }),
    ).toBeNull()

    const train = trainScene()
    delete train.slots
    const slotlessContext = contextFor(scene, workspace(train))
    expect(
      canDropHierarchyEntity(scene, slotlessContext, 'door_1', {
        kind: 'inside',
        entityId: 'train_1',
      }),
    ).toBe(false)
    expect(
      canDropHierarchyEntity(scene, slotlessContext, 'door_1', {
        kind: 'before',
        entityId: 'button_1',
      }),
    ).toBe(false)
    expect(
      canDropHierarchyEntity(scene, slotlessContext, 'button_1', {
        kind: 'inside',
        entityId: 'train_1',
      }),
    ).toBe(true)
  })
})
