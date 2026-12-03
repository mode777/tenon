import {
  cloneJson,
  type SchemaEvent,
  type SchemaField,
} from '../core/schema'
import {
  entityById,
  entityEvents,
  entityLabel,
  enumForField,
  normalizeTransform,
  sceneSurface,
  sceneWorkspacePath,
  type EntityTransform,
  type SceneDocument,
  type SceneValidationContext,
  type Vec3,
} from '../core/scene'

export type RuntimeAxis = 'x' | 'y' | 'z'

export interface BindableEvent {
  key: string
  entityId: string
  entityLabel: string
  eventName: string
  event: SchemaEvent
  originDefinitionId: string
  promoted: boolean
  scope: 'root' | 'promoted'
}

export type RuntimeAction =
  | { type: 'log'; message?: string }
  | { type: 'rotate'; entityId: string; axis: RuntimeAxis; degrees: number }

export interface RuntimeBinding {
  id: string
  eventKey: string
  action: RuntimeAction
}

export interface RuntimeEventLogEntry {
  id: number
  eventKey: string
  entityId: string
  entityLabel: string
  eventName: string
  payload: Record<string, unknown>
  results: string[]
}

export function eventKey(entityId: string, eventName: string): string {
  return `${entityId}::${eventName}`
}

/** Stable key for a transcript runtime overlay, scoped to the owning document. */
export function runtimeEntityKey(
  scene: SceneDocument,
  entityId: string,
  context: SceneValidationContext,
): string {
  return `${sceneWorkspacePath(scene, context) ?? scene.id}#${entityId}`
}

/**
 * Events a host can bind in the current document: the document's public surface
 * and, in level mode, each scene instance's public surface. Internal entities
 * are not listed.
 */
export function bindableEvents(
  document: SceneDocument,
  context: SceneValidationContext,
  levelMode = false,
): BindableEvent[] {
  const root = entityById(document, document.root)
  const events: BindableEvent[] = sceneSurface(document, context).events.map((event) => ({
    key: eventKey(document.root, event.name),
    entityId: document.root,
    entityLabel: root ? entityLabel(root) : document.root,
    eventName: event.name,
    event: event.event,
    originDefinitionId: event.originDefinitionId,
    promoted: event.promoted,
    scope: event.promoted ? 'promoted' : 'root',
  }))

  if (!levelMode) return events

  for (const entity of document.entities) {
    if (!entity.scene) continue
    for (const item of entityEvents(document, entity, context)) {
      events.push({
        key: eventKey(entity.id, item.name),
        entityId: entity.id,
        entityLabel: entityLabel(entity),
        eventName: item.name,
        event: item.event,
        originDefinitionId: item.originDefinitionId,
        promoted: item.promoted,
        scope: item.promoted ? 'promoted' : 'root',
      })
    }
  }
  return events
}

export function eventPayloadFields(event: SchemaEvent): Array<[string, SchemaField]> {
  return Object.entries(event.payload ?? {})
}

function defaultForField(
  field: SchemaField,
  context?: SceneValidationContext,
  originDefinitionId?: string,
): unknown {
  if (field.default !== undefined) return cloneJson(field.default)
  switch (field.type) {
    case 'bool':
      return false
    case 'int':
    case 'float':
      return 0
    case 'enum': {
      const values = context && originDefinitionId
        ? enumForField(field, originDefinitionId, context)?.enumDef.values
        : undefined
      return values?.[0] ?? ''
    }
    case 'color':
      return [1, 1, 1]
    case 'vec2':
      return [0, 0]
    case 'vec3':
      return [0, 0, 0]
    default:
      return ''
  }
}

export function defaultPayload(
  event: SchemaEvent,
  context?: SceneValidationContext,
  originDefinitionId?: string,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  for (const [name, field] of eventPayloadFields(event)) {
    payload[name] = defaultForField(field, context, originDefinitionId)
  }
  return payload
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isVector(value: unknown, length: number): boolean {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every((item) => isFiniteNumber(item))
  )
}

function validateValue(
  field: SchemaField,
  value: unknown,
  context?: SceneValidationContext,
  originDefinitionId?: string,
): string | null {
  switch (field.type) {
    case 'string':
    case 'entityRef':
    case 'assetRef':
      return typeof value === 'string' ? null : 'expected a string'
    case 'int':
      return Number.isInteger(value) ? null : 'expected an integer'
    case 'float':
      return isFiniteNumber(value) ? null : 'expected a number'
    case 'bool':
      return typeof value === 'boolean' ? null : 'expected true or false'
    case 'enum': {
      if (typeof value !== 'string') return 'expected an enum value'
      const values = context && originDefinitionId
        ? enumForField(field, originDefinitionId, context)?.enumDef.values
        : undefined
      return values && !values.includes(value)
        ? `expected one of ${values.join(', ')}`
        : null
    }
    case 'color':
      return (isVector(value, 3) || isVector(value, 4)) ? null : 'expected three or four numbers'
    case 'vec2':
      return isVector(value, 2) ? null : 'expected two numbers'
    case 'vec3':
      return isVector(value, 3) ? null : 'expected three numbers'
    default:
      return null
  }
}

export function validatePayload(
  event: SchemaEvent,
  payload: Record<string, unknown>,
  context?: SceneValidationContext,
  originDefinitionId?: string,
): string[] {
  const issues: string[] = []
  const declared = event.payload ?? {}
  for (const [name, field] of Object.entries(declared)) {
    if (payload[name] === undefined) {
      issues.push(`Payload "${name}" is required.`)
      continue
    }
    const problem = validateValue(field, payload[name], context, originDefinitionId)
    if (problem) issues.push(`Payload "${name}": ${problem}.`)
  }
  for (const name of Object.keys(payload)) {
    if (!(name in declared)) issues.push(`Payload "${name}" is not declared.`)
  }
  return issues
}

/**
 * Apply every binding for an emitted event. The returned transform map is a
 * transient runtime overlay; it is never written back to the scene document.
 */
export function applyRuntimeEvent(
  source: BindableEvent,
  bindings: RuntimeBinding[],
  payload: Record<string, unknown>,
  document: SceneDocument,
  context: SceneValidationContext,
  currentTransforms: Record<string, EntityTransform>,
  id: number,
): { entry: RuntimeEventLogEntry; transforms: Record<string, EntityTransform> } {
  const transforms = { ...currentTransforms }
  const results: string[] = []

  for (const binding of bindings.filter((item) => item.eventKey === source.key)) {
    if (binding.action.type === 'log') {
      results.push(binding.action.message?.trim() || `Log binding ${binding.id}`)
      continue
    }

    const target = entityById(document, binding.action.entityId)
    if (!target) {
      results.push(`Missing target "${binding.action.entityId}"`)
      continue
    }

    const key = runtimeEntityKey(document, target.id, context)
    const base = normalizeTransform(transforms[key] ?? target.transform)
    const rotation: Vec3 = [...base.rotation]
    const index = binding.action.axis === 'x' ? 0 : binding.action.axis === 'y' ? 1 : 2
    rotation[index] += binding.action.degrees
    transforms[key] = {
      position: [...base.position],
      rotation,
      scale: [...base.scale],
    }
    results.push(
      `Rotate ${target.id} ${binding.action.axis.toUpperCase()} ${binding.action.degrees}°`,
    )
  }

  if (results.length === 0) results.push('No bindings matched.')

  return {
    entry: {
      id,
      eventKey: source.key,
      entityId: source.entityId,
      entityLabel: source.entityLabel,
      eventName: source.eventName,
      payload: cloneJson(payload),
      results,
    },
    transforms,
  }
}
