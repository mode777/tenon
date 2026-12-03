import { describe, expect, it } from 'vitest'
import { contextFor, levelScene, trainScene, workspace } from './panels/panel-test-fixtures'
import {
  applyRuntimeEvent,
  bindableEvents,
  defaultPayload,
  runtimeEntityKey,
  validatePayload,
} from './runtime-harness'

function setup() {
  const doc = levelScene()
  const loaded = workspace()
  return { doc, context: contextFor(doc, loaded) }
}

describe('runtime harness', () => {
  it('lists host-visible events, including scene-instance promotions', () => {
    const { doc, context } = setup()
    const events = bindableEvents(doc, context, true)

    const pressed = events.find((event) => event.key === 'train_1::onButtonPressed')
    expect(pressed).toBeTruthy()
    expect(pressed?.promoted).toBe(true)
    expect(pressed?.entityLabel).toBe('train')

    const held = events.find((event) => event.key === 'train_1::onButtonHeld')
    expect(held?.event.payload?.seconds.type).toBe('float')

    expect(events.some((event) => event.entityId === 'start_button')).toBe(false)
    expect(events.every((event) => event.entityId === doc.root || event.entityId === 'train_1'))
      .toBe(true)
  })

  it('limits a reusable scene to its public event surface', () => {
    const train = trainScene()
    const context = contextFor(train, workspace(), '/scenes/train.scene.json')
    const events = bindableEvents(train, context, false)

    expect(events.map((event) => event.eventName).sort()).toEqual([
      'onButtonHeld',
      'onButtonPressed',
    ])
    expect(events.every((event) => event.entityId === train.root)).toBe(true)
  })

  it('applies a rotation binding as a transient overlay', () => {
    const { doc, context } = setup()
    const source = bindableEvents(doc, context, true).find(
      (event) => event.key === 'train_1::onButtonPressed',
    )!
    const result = applyRuntimeEvent(
      source,
      [
        {
          id: 'binding-1',
          eventKey: source.key,
          action: { type: 'rotate', entityId: 'door_1', axis: 'y', degrees: 90 },
        },
      ],
      {},
      doc,
      context,
      {},
      1,
    )

    expect(result.entry.results).toEqual(['Rotate door_1 Y 90°'])
    const key = runtimeEntityKey(doc, 'door_1', context)
    expect(result.transforms[key].rotation).toEqual([0, 90, 0])
    expect(doc.entities.find((entity) => entity.id === 'door_1')?.transform?.rotation).toBeUndefined()
  })

  it('logs an unmatched event without changing transforms', () => {
    const { doc, context } = setup()
    const source = bindableEvents(doc, context, true).find(
      (event) => event.key === 'train_1::onButtonPressed',
    )!
    const result = applyRuntimeEvent(source, [], {}, doc, context, {}, 2)

    expect(result.entry.results).toEqual(['No bindings matched.'])
    expect(result.transforms).toEqual({})
  })

  it('defaults and validates typed payloads', () => {
    const { doc, context } = setup()
    const source = bindableEvents(doc, context, true).find(
      (event) => event.key === 'train_1::onButtonHeld',
    )!

    expect(defaultPayload(source.event, context, source.originDefinitionId)).toEqual({
      seconds: 0.5,
    })
    expect(validatePayload(source.event, { seconds: 0.75 })).toEqual([])
    expect(validatePayload(source.event, { seconds: 'soon' })).toEqual([
      'Payload "seconds": expected a number.',
    ])
    expect(validatePayload(source.event, { seconds: 1, extra: true })).toEqual([
      'Payload "extra" is not declared.',
    ])
  })
})
