import { useMemo, useState } from 'react'
import type { SchemaField } from '../core/schema'
import {
  enumForField,
  type SceneDocument,
  type SceneValidationContext,
} from '../core/scene'
import {
  bindableEvents,
  defaultPayload,
  eventPayloadFields,
  validatePayload,
  type BindableEvent,
  type RuntimeAction,
  type RuntimeAxis,
  type RuntimeBinding,
  type RuntimeEventLogEntry,
} from './runtime-harness'

type RuntimeTab = 'events' | 'bindings' | 'log'

function payloadSummary(event: BindableEvent): string {
  const fields = eventPayloadFields(event.event)
  return fields.length === 0
    ? 'no payload'
    : `${fields.length} payload field${fields.length === 1 ? '' : 's'}`
}

function PayloadInput({
  name,
  field,
  value,
  context,
  originDefinitionId,
  onChange,
}: {
  name: string
  field: SchemaField
  value: unknown
  context: SceneValidationContext
  originDefinitionId: string
  onChange: (value: unknown) => void
}) {
  const label = `Payload ${name}`
  const vector = (length: number) => {
    const serialized = Array.isArray(value) ? value.join(', ') : ''
    return (
      <input
        aria-label={label}
        type="text"
        value={serialized}
        placeholder={Array.from({ length }, () => '0').join(', ')}
        onChange={(event) => {
          const parts = event.target.value
            .split(',')
            .map((part) => Number(part.trim()))
          onChange(parts)
        }}
      />
    )
  }

  if (field.type === 'bool') {
    return (
      <label className="scene-runtime-check">
        <input
          aria-label={label}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{name}</span>
      </label>
    )
  }

  if (field.type === 'enum') {
    const values = enumForField(field, originDefinitionId, context)?.enumDef.values ?? []
    return (
      <label className="scene-runtime-field">
        <span>{name}</span>
        <select
          aria-label={label}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
        >
          {values.length === 0 && <option value="">—</option>}
          {values.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </label>
    )
  }

  if (field.type === 'int') {
    return (
      <label className="scene-runtime-field">
        <span>{name} <em>int</em></span>
        <input
          aria-label={label}
          type="number"
          step={1}
          value={typeof value === 'number' ? value : 0}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </label>
    )
  }

  if (field.type === 'float') {
    return (
      <label className="scene-runtime-field">
        <span>{name} <em>float</em></span>
        <input
          aria-label={label}
          type="number"
          step={0.1}
          value={typeof value === 'number' ? value : 0}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </label>
    )
  }

  if (field.type === 'color') {
    return (
      <label className="scene-runtime-field">
        <span>{name} <em>color</em></span>
        {vector(3)}
      </label>
    )
  }

  if (field.type === 'vec2') {
    return (
      <label className="scene-runtime-field">
        <span>{name} <em>vec2</em></span>
        {vector(2)}
      </label>
    )
  }

  if (field.type === 'vec3') {
    return (
      <label className="scene-runtime-field">
        <span>{name} <em>vec3</em></span>
        {vector(3)}
      </label>
    )
  }

  return (
    <label className="scene-runtime-field">
      <span>{name} <em>{field.type}</em></span>
      <input
        aria-label={label}
        type="text"
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export interface RuntimeHarnessProps {
  doc: SceneDocument
  context: SceneValidationContext
  levelMode: boolean
  bindings: RuntimeBinding[]
  log: RuntimeEventLogEntry[]
  onAddBinding: (eventKey: string, action: RuntimeAction) => void
  onRemoveBinding: (id: string) => void
  onEmit: (event: BindableEvent, payload: Record<string, unknown>) => void
  onClearLog: () => void
  onReset: () => void
  onClose: () => void
}

export function RuntimeHarness({
  doc,
  context,
  levelMode,
  bindings,
  log,
  onAddBinding,
  onRemoveBinding,
  onEmit,
  onClearLog,
  onReset,
  onClose,
}: RuntimeHarnessProps) {
  const [tab, setTab] = useState<RuntimeTab>('events')
  const [emitKey, setEmitKey] = useState<string | null>(null)
  const [payloadDraft, setPayloadDraft] = useState<Record<string, unknown>>({})
  const [payloadError, setPayloadError] = useState<string | null>(null)
  const [bindingEventKey, setBindingEventKey] = useState('')
  const [bindingAction, setBindingAction] = useState<'log' | 'rotate'>('rotate')
  const [bindingTarget, setBindingTarget] = useState('')
  const [bindingAxis, setBindingAxis] = useState<RuntimeAxis>('y')
  const [bindingDegrees, setBindingDegrees] = useState(90)
  const [bindingMessage, setBindingMessage] = useState('')

  const events = useMemo(
    () => bindableEvents(doc, context, levelMode),
    [context, doc, levelMode],
  )
  const effectiveBindingEvent = events.some((event) => event.key === bindingEventKey)
    ? bindingEventKey
    : (events[0]?.key ?? '')
  const effectiveBindingTarget = doc.entities.some((entity) => entity.id === bindingTarget)
    ? bindingTarget
    : (doc.entities[0]?.id ?? '')

  const startEmit = (event: BindableEvent) => {
    const fields = eventPayloadFields(event.event)
    if (fields.length === 0) {
      onEmit(event, {})
      setEmitKey(null)
      setPayloadError(null)
      setTab('log')
      return
    }
    setEmitKey(event.key)
    setPayloadDraft(defaultPayload(event.event, context, event.originDefinitionId))
    setPayloadError(null)
  }

  const submitPayload = (event: BindableEvent) => {
    const issues = validatePayload(
      event.event,
      payloadDraft,
      context,
      event.originDefinitionId,
    )
    if (issues.length > 0) {
      setPayloadError(issues.join(' '))
      return
    }
    onEmit(event, payloadDraft)
    setEmitKey(null)
    setPayloadError(null)
    setTab('log')
  }

  const addBinding = () => {
    const event = events.find((item) => item.key === effectiveBindingEvent)
    if (!event) return
    if (bindingAction === 'rotate') {
      if (!effectiveBindingTarget) return
      onAddBinding(event.key, {
        type: 'rotate',
        entityId: effectiveBindingTarget,
        axis: bindingAxis,
        degrees: bindingDegrees,
      })
      return
    }
    onAddBinding(event.key, {
      type: 'log',
      ...(bindingMessage.trim() ? { message: bindingMessage.trim() } : {}),
    })
  }

  return (
    <aside className="scene-runtime" role="dialog" aria-label="Runtime harness">
      <header className="scene-runtime-header">
        <div className="scene-runtime-title">
          <strong>Runtime harness</strong>
          <span>{events.length} events · {bindings.length} bindings</span>
        </div>
        <div className="scene-runtime-actions">
          <button type="button" className="button tiny ghost" onClick={onReset}>
            Reset runtime
          </button>
          <button type="button" className="button tiny ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </header>

      <div className="scene-drawer-tabs scene-runtime-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'events'}
          className={tab === 'events' ? 'active' : ''}
          onClick={() => setTab('events')}
        >
          Events
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'bindings'}
          className={tab === 'bindings' ? 'active' : ''}
          onClick={() => setTab('bindings')}
        >
          Bindings
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'log'}
          className={tab === 'log' ? 'active' : ''}
          onClick={() => setTab('log')}
        >
          Event log
          <span className="scene-pill">{log.length}</span>
        </button>
      </div>

      <div className="scene-runtime-body">
        {tab === 'events' && (
          <div className="scene-runtime-events">
            {events.length === 0 ? (
              <p className="scene-empty-note">No bindable events in this document.</p>
            ) : (
              <ul className="scene-runtime-list">
                {events.map((event) => {
                  const bound = bindings.filter((binding) => binding.eventKey === event.key).length
                  return (
                    <li key={event.key} className="scene-runtime-event">
                      <div className="scene-runtime-event-row">
                        <div className="scene-runtime-event-copy">
                          <strong>{event.eventName}</strong>
                          <span>{event.entityLabel} · {event.entityId}</span>
                        </div>
                        <div className="scene-runtime-event-meta">
                          <span className={`scene-promoted ${event.promoted ? '' : 'root'}`}>
                            {event.scope}
                          </span>
                          <span>{payloadSummary(event)}</span>
                          {bound > 0 && <span>{bound} bound</span>}
                          <button
                            type="button"
                            className="button tiny primary"
                            aria-label={`Emit ${event.entityId}.${event.eventName}`}
                            onClick={() => startEmit(event)}
                          >
                            Emit
                          </button>
                        </div>
                      </div>
                      {emitKey === event.key && (
                        <form
                          className="scene-runtime-payload"
                          onSubmit={(submitEvent) => {
                            submitEvent.preventDefault()
                            submitPayload(event)
                          }}
                        >
                          {eventPayloadFields(event.event).map(([name, field]) => (
                            <PayloadInput
                              key={name}
                              name={name}
                              field={field}
                              value={payloadDraft[name]}
                              context={context}
                              originDefinitionId={event.originDefinitionId}
                              onChange={(value) => {
                                setPayloadDraft((draft) => ({ ...draft, [name]: value }))
                                setPayloadError(null)
                              }}
                            />
                          ))}
                          {payloadError && <p className="scene-runtime-error">{payloadError}</p>}
                          <div className="scene-runtime-form-actions">
                            <button type="submit" className="button tiny primary">
                              Fire event
                            </button>
                            <button
                              type="button"
                              className="button tiny ghost"
                              onClick={() => {
                                setEmitKey(null)
                                setPayloadError(null)
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        {tab === 'bindings' && (
          <div className="scene-runtime-bindings">
            <div className="scene-runtime-form">
              <label className="scene-runtime-field">
                <span>Event</span>
                <select
                  aria-label="Binding event"
                  value={effectiveBindingEvent}
                  onChange={(event) => setBindingEventKey(event.target.value)}
                >
                  {events.map((event) => (
                    <option key={event.key} value={event.key}>
                      {event.entityLabel} · {event.eventName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="scene-runtime-field">
                <span>Action</span>
                <select
                  aria-label="Binding action"
                  value={bindingAction}
                  onChange={(event) => setBindingAction(event.target.value as 'log' | 'rotate')}
                >
                  <option value="rotate">Rotate entity</option>
                  <option value="log">Log only</option>
                </select>
              </label>
              {bindingAction === 'rotate' ? (
                <>
                  <label className="scene-runtime-field">
                    <span>Target</span>
                    <select
                      aria-label="Binding target"
                      value={effectiveBindingTarget}
                      onChange={(event) => setBindingTarget(event.target.value)}
                    >
                      {doc.entities.map((entity) => (
                        <option key={entity.id} value={entity.id}>
                          {entity.id}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="scene-runtime-field">
                    <span>Axis</span>
                    <select
                      aria-label="Binding axis"
                      value={bindingAxis}
                      onChange={(event) => setBindingAxis(event.target.value as RuntimeAxis)}
                    >
                      <option value="x">X</option>
                      <option value="y">Y</option>
                      <option value="z">Z</option>
                    </select>
                  </label>
                  <label className="scene-runtime-field">
                    <span>Degrees</span>
                    <input
                      aria-label="Binding degrees"
                      type="number"
                      step={1}
                      value={bindingDegrees}
                      onChange={(event) => setBindingDegrees(Number(event.target.value))}
                    />
                  </label>
                </>
              ) : (
                <label className="scene-runtime-field">
                  <span>Message</span>
                  <input
                    aria-label="Binding message"
                    type="text"
                    placeholder="Optional log message"
                    value={bindingMessage}
                    onChange={(event) => setBindingMessage(event.target.value)}
                  />
                </label>
              )}
              <div className="scene-runtime-form-actions">
                <button
                  type="button"
                  className="button tiny primary"
                  disabled={!effectiveBindingEvent || (bindingAction === 'rotate' && !effectiveBindingTarget)}
                  onClick={addBinding}
                >
                  Bind event
                </button>
              </div>
            </div>

            {bindings.length === 0 ? (
              <p className="scene-empty-note">No bindings. Add one above, then emit its event.</p>
            ) : (
              <ul className="scene-runtime-list">
                {bindings.map((binding) => {
                  const event = events.find((item) => item.key === binding.eventKey)
                  const action = binding.action.type === 'rotate'
                    ? `Rotate ${binding.action.entityId} ${binding.action.axis.toUpperCase()} ${binding.action.degrees}°`
                    : (binding.action.message || 'Log')
                  return (
                    <li key={binding.id} className="scene-runtime-binding">
                      <span>
                        {event ? `${event.entityLabel} · ${event.eventName}` : binding.eventKey}
                      </span>
                      <span>{action}</span>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`Remove binding ${binding.id}`}
                        onClick={() => onRemoveBinding(binding.id)}
                      >
                        Remove
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}

        {tab === 'log' && (
          <div className="scene-runtime-log">
            {log.length === 0 ? (
              <p className="scene-empty-note">No events emitted yet.</p>
            ) : (
              <ul className="scene-runtime-list">
                {log.map((entry) => (
                  <li key={entry.id} className="scene-runtime-log-entry">
                    <div className="scene-runtime-event-row">
                      <div className="scene-runtime-event-copy">
                        <strong>#{entry.id} {entry.eventName}</strong>
                        <span>{entry.entityLabel} · {entry.entityId}</span>
                      </div>
                      <span className="scene-runtime-event-meta">
                        {Object.keys(entry.payload).length === 0
                          ? 'no payload'
                          : JSON.stringify(entry.payload)}
                      </span>
                    </div>
                    <ul className="scene-runtime-results">
                      {entry.results.map((result, index) => (
                        <li key={`${entry.id}-${index}`}>{result}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
            {log.length > 0 && (
              <button type="button" className="button tiny ghost" onClick={onClearLog}>
                Clear log
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
