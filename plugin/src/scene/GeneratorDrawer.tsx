import {
  applyGeneratorPreset,
  type GeneratorParameterDescriptor,
  type GeneratorScalar,
} from '../core/generator'
import type { ResolvedGeneratorNode } from './generator-instances'
import type { GeneratorRunStatus } from './generator-runtime'

function parameterValue(
  value: GeneratorScalar | undefined,
  descriptor: GeneratorParameterDescriptor,
): GeneratorScalar {
  if (value !== undefined) return value
  if (descriptor.default !== undefined) return descriptor.default as GeneratorScalar
  if (descriptor.type === 'boolean') return false
  if (descriptor.type === 'number' || descriptor.type === 'integer') return 0
  return ''
}

function valuesAfterChange(
  instance: ResolvedGeneratorNode,
  descriptor: GeneratorParameterDescriptor,
  value: GeneratorScalar,
): Record<string, GeneratorScalar> {
  const next = { ...instance.values, [descriptor.key]: value }
  if (Array.isArray(descriptor.enum) && typeof value === 'string') {
    return applyGeneratorPreset(instance.node.payload, next, value).values
  }
  return next
}

function ParameterControl({
  descriptor,
  value,
  onChange,
}: {
  descriptor: GeneratorParameterDescriptor
  value: GeneratorScalar | undefined
  onChange: (value: GeneratorScalar) => void
}) {
  const current = parameterValue(value, descriptor)
  const label = descriptor.title ?? descriptor.key
  if (descriptor.type === 'boolean') {
    return (
      <label className="scene-generator-check">
        <input
          type="checkbox"
          aria-label={label}
          checked={Boolean(current)}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>{label}</span>
      </label>
    )
  }
  if (Array.isArray(descriptor.enum) && descriptor.enum.length > 0) {
    return (
      <label className="scene-generator-field">
        <span>{label}</span>
        <select
          aria-label={label}
          value={String(current)}
          onChange={(event) => onChange(event.target.value)}
        >
          {descriptor.enum.map((option) => (
            <option key={String(option)} value={String(option)}>
              {String(option)}
            </option>
          ))}
        </select>
      </label>
    )
  }
  if (descriptor.format === 'color') {
    return (
      <label className="scene-generator-field">
        <span>{label}</span>
        <input
          type="color"
          aria-label={label}
          value={typeof current === 'string' ? current : '#000000'}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
    )
  }
  if (descriptor.type === 'number' || descriptor.type === 'integer') {
    return (
      <label className="scene-generator-field">
        <span>
          {label} <em>{descriptor.unit ?? descriptor.type}</em>
        </span>
        <input
          type="number"
          aria-label={label}
          value={typeof current === 'number' ? current : 0}
          min={descriptor.minimum}
          max={descriptor.maximum}
          step={descriptor.multipleOf ?? (descriptor.type === 'integer' ? 1 : 'any')}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (Number.isFinite(next)) onChange(next)
          }}
        />
        {descriptor.description && <small>{descriptor.description}</small>}
      </label>
    )
  }
  return (
    <label className="scene-generator-field">
      <span>{label}</span>
      <input
        type="text"
        aria-label={label}
        value={typeof current === 'string' ? current : String(current)}
        onChange={(event) => onChange(event.target.value)}
      />
      {descriptor.description && <small>{descriptor.description}</small>}
    </label>
  )
}

function statusLabel(status: GeneratorRunStatus | undefined): string {
  return status?.state ?? 'idle'
}

export interface GeneratorDrawerProps {
  instances: ResolvedGeneratorNode[]
  selection: string | null
  statuses: Record<string, GeneratorRunStatus>
  onSetValues: (instance: ResolvedGeneratorNode, values: Record<string, GeneratorScalar>) => void
  onResetValues: (instance: ResolvedGeneratorNode) => void
  onRetry: (key: string) => void
  onExport: (instance: ResolvedGeneratorNode) => void
  exportingKey?: string | null
  onClose: () => void
}

export function GeneratorDrawer({
  instances,
  selection,
  statuses,
  onSetValues,
  onResetValues,
  onRetry,
  onExport,
  exportingKey,
  onClose,
}: GeneratorDrawerProps) {
  const selected = selection ? instances.filter((instance) => instance.entityId === selection) : []
  return (
    <section className="scene-generator" aria-label="Generators">
      <header className="scene-generator-header">
        <div className="scene-generator-title">
          <strong>Generators</strong>
          <span>
            {selection
              ? `${selected.length} node${selected.length === 1 ? '' : 's'} on ${selection}`
              : 'Select an entity with a generator-enabled GLB'}
          </span>
        </div>
        <button type="button" className="button tiny ghost" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="scene-generator-body">
        {!selection && (
          <p className="scene-empty-note">
            Select an entity whose assetRef points to a GLB carrying TENON_generator.
          </p>
        )}
        {selection && selected.length === 0 && (
          <p className="scene-empty-note">This entity has no generator-enabled asset parameters.</p>
        )}
        {selected.map((instance) => {
          const status = statuses[instance.key]
          const errors = instance.issues.filter((issue) => issue.severity === 'error')
          return (
            <article className="scene-generator-node" key={instance.key}>
              <div className="scene-generator-node-head">
                <div>
                  <strong>{instance.node.name ?? `Node ${instance.node.index}`}</strong>
                  <span>
                    {instance.field} · {instance.assetPath}
                  </span>
                </div>
                <span className={`scene-generator-status ${status?.state ?? 'idle'}`}>
                  {statusLabel(status)}
                </span>
              </div>
              {instance.entry === undefined && (
                <p className="scene-generator-note">
                  Using the GLB defaults. Editing a value stores the full map in the scene.
                </p>
              )}
              {status?.cache && status.cache !== 'unavailable' && (
                <p className={`scene-generator-cache ${status.cache}`}>
                  {status.cache === 'hit'
                    ? 'Loaded from .tenon cache.'
                    : status.cache === 'written'
                      ? 'Saved to .tenon cache.'
                      : 'Cache write failed; preview is still current.'}
                </p>
              )}
              {status?.cacheWarning && (
                <p className="scene-generator-warning">{status.cacheWarning}</p>
              )}
              {errors.length > 0 && (
                <ul className="scene-generator-issues">
                  {errors.map((issue, index) => (
                    <li key={`${issue.code}-${index}`}>{issue.message}</li>
                  ))}
                </ul>
              )}
              {status?.error && <p className="scene-generator-error">{status.error}</p>}
              {status?.warnings?.map((warning) => (
                <p className="scene-generator-warning" key={warning}>
                  {warning}
                </p>
              ))}
              <div className="scene-generator-params">
                {instance.node.payload.parameters.schema.map((descriptor) => (
                  <ParameterControl
                    key={descriptor.key}
                    descriptor={descriptor}
                    value={instance.values[descriptor.key]}
                    onChange={(value) =>
                      onSetValues(instance, valuesAfterChange(instance, descriptor, value))
                    }
                  />
                ))}
              </div>
              <div className="scene-generator-actions">
                <button
                  type="button"
                  className="button tiny ghost"
                  onClick={() => onRetry(instance.key)}
                  disabled={status?.state === 'running' || status?.state === 'queued'}
                >
                  Re-bake
                </button>
                <button
                  type="button"
                  className="button tiny ghost"
                  onClick={() => onResetValues(instance)}
                  disabled={instance.entry === undefined}
                >
                  Reset
                </button>
                <button
                  type="button"
                  className="button tiny ghost"
                  onClick={() => onExport(instance)}
                  disabled={status?.state !== 'ready' || exportingKey === instance.key}
                >
                  Export GLB
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
