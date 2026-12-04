import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { TenonHostClient, TenonError } from '@tenon/sdk'
import { validateGlb } from '@tenon/output-validator'
import type { GeneratorDescriptor, ValuePair } from '@tenon/protocol'
import { sortedGeneratorImports, type GeneratorPayload, type GeneratorScalar } from '../core/generator'
import { sha256Hex } from '../core/hash'
import {
  generatorPreviewGroupKey,
  type ResolvedGeneratorNode,
} from './generator-instances'
import type { GeneratorCache } from './generator-cache'
import { loadGeneratorPreview, type GeneratorPreview } from './generator-preview'

export const DEFAULT_GENERATOR_HOST_URL =
  'https://mode777.github.io/tenon-generator-host/v1/embed.html'

export type GeneratorRunState = 'idle' | 'queued' | 'running' | 'ready' | 'error'

export interface GeneratorRunStatus {
  state: GeneratorRunState
  error?: string
  warnings?: string[]
  cache?: 'hit' | 'written' | 'unavailable' | 'error'
  cacheWarning?: string
}

export interface GeneratorRunResult {
  glb: ArrayBuffer
  stats: unknown
  warnings: string[]
}

export interface HostSessionLike {
  run(values: ValuePair[]): Promise<{
    glb: ArrayBuffer
    stats?: unknown
    warnings?: string[]
  }>
  cancel?(): void
  dispose(): Promise<void>
}

export interface HostClientLike {
  createSession(generator: GeneratorDescriptor): Promise<HostSessionLike>
  dispose(): Promise<void> | void
}

export interface HostClientFactory {
  create(src: string): HostClientLike
}

const defaultFactory: HostClientFactory = {
  create(src) {
    return new TenonHostClient({ src })
  },
}

export class GeneratorRuntimeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'GeneratorRuntimeError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  if (error instanceof TenonError) return `${error.code}: ${error.message}`
  if (error instanceof GeneratorRuntimeError) return `${error.code}: ${error.message}`
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    'message' in error
  ) {
    return `${String((error as { code: unknown }).code)}: ${String(
      (error as { message: unknown }).message,
    )}`
  }
  if (error instanceof Error) return error.message
  return String(error)
}

export { sha256Hex }

export interface ResolvedGeneratorSource {
  text: string
  sha256: string
  kind: 'inline' | 'url'
  url?: string
  origin?: string
}

export async function resolveGeneratorSource(
  payload: GeneratorPayload,
): Promise<ResolvedGeneratorSource> {
  const generator = payload.generator
  const source = typeof generator.source === 'string' ? generator.source : undefined
  const url = typeof generator.url === 'string' ? generator.url : undefined
  const expected = typeof generator.sha256 === 'string' ? generator.sha256 : undefined
  if (source !== undefined) {
    const sha256 = await sha256Hex(source)
    if (expected !== undefined && sha256 !== expected) {
      throw new GeneratorRuntimeError(
        'source-hash',
        `The inline generator source does not match ${expected}.`,
      )
    }
    return { text: source, sha256, kind: 'inline' }
  }
  if (url !== undefined) {
    let response: Response
    try {
      response = await fetch(url)
    } catch (error) {
      throw new GeneratorRuntimeError(
        'source-fetch',
        `Could not fetch generator source from ${url}: ${errorMessage(error)}`,
      )
    }
    if (!response.ok) {
      throw new GeneratorRuntimeError(
        'source-fetch',
        `Could not fetch generator source from ${url}: HTTP ${response.status}.`,
      )
    }
    const text = await response.text()
    const sha256 = await sha256Hex(text)
    if (expected !== undefined && sha256 !== expected) {
      throw new GeneratorRuntimeError(
        'source-hash',
        `The fetched generator source does not match ${expected}.`,
      )
    }
    return { text, sha256, kind: 'url', url, origin: new URL(url).origin }
  }
  throw new GeneratorRuntimeError('source-missing', 'The generator payload has no source or url.')
}

export function generatorDescriptor(
  payload: GeneratorPayload,
  source: ResolvedGeneratorSource,
): GeneratorDescriptor {
  const generator = payload.generator
  if (generator.format !== 'javascript-esm' || generator.formatVersion !== 1) {
    throw new GeneratorRuntimeError(
      'runtime-unsupported',
      `Unsupported generator format ${String(generator.format)}@${String(generator.formatVersion)}.`,
    )
  }
  const runtimeVersion = generator.runtime?.version
  if (generator.runtime?.name !== 'three') {
    throw new GeneratorRuntimeError(
      'runtime-unsupported',
      `Unsupported generator runtime "${String(generator.runtime?.name)}".`,
    )
  }
  if (typeof runtimeVersion !== 'string' || runtimeVersion.length === 0) {
    throw new GeneratorRuntimeError('runtime-unsupported', 'The generator payload has no runtime version.')
  }
  const imports: Record<string, string> = {}
  if (isRecord(generator.imports)) {
    for (const [specifier, target] of Object.entries(generator.imports)) {
      if (typeof target === 'string') imports[specifier] = target
    }
  }
  const descriptor: GeneratorDescriptor = {
    format: 'javascript-esm',
    formatVersion: 1,
    entry: typeof generator.entry === 'string' && generator.entry ? generator.entry : 'default',
    source,
    runtime: { name: 'three', version: runtimeVersion },
    imports,
  }
  if (isRecord(generator.license)) {
    descriptor.license = generator.license as unknown as GeneratorDescriptor['license']
  }
  if (isRecord(payload.provenance)) {
    descriptor.provenance = payload.provenance as GeneratorDescriptor['provenance']
  }
  if (isRecord(generator.metadata)) descriptor.metadata = generator.metadata
  return descriptor
}

export function generatorValuePairs(
  payload: GeneratorPayload,
  values: Record<string, GeneratorScalar>,
): ValuePair[] {
  return payload.parameters.schema.map((descriptor) => {
    const value = values[descriptor.key]
    if (value === undefined) {
      throw new GeneratorRuntimeError(
        'generator-value',
        `Parameter "${descriptor.key}" has no value.`,
      )
    }
    return [descriptor.key, value]
  })
}

function sessionKey(node: ResolvedGeneratorNode): string {
  return [
    node.assetPath,
    node.node.index,
    node.node.payload.generator.sha256 ?? '',
    node.node.payload.generator.runtime?.version ?? '',
    JSON.stringify(sortedGeneratorImports(node.node.payload.generator.imports)),
  ].join('|')
}

export class GeneratorHostRunner {
  private readonly src: string
  private readonly factory: HostClientFactory
  private client: HostClientLike | null = null
  private readonly sessions = new Map<string, HostSessionLike>()

  constructor(options: { src?: string; factory?: HostClientFactory } = {}) {
    this.src = options.src ?? DEFAULT_GENERATOR_HOST_URL
    this.factory = options.factory ?? defaultFactory
  }

  private hostClient(): HostClientLike {
    if (!this.client) this.client = this.factory.create(this.src)
    return this.client
  }

  async run(node: ResolvedGeneratorNode): Promise<GeneratorRunResult> {
    const errors = node.issues.filter((issue) => issue.severity === 'error')
    if (errors.length > 0) {
      throw new GeneratorRuntimeError('generator-invalid', errors[0]!.message)
    }
    const source = await resolveGeneratorSource(node.node.payload)
    const descriptor = generatorDescriptor(node.node.payload, source)
    const key = sessionKey(node)
    let session = this.sessions.get(key)
    if (!session) {
      session = await this.hostClient().createSession(descriptor)
      this.sessions.set(key, session)
    }
    const values = generatorValuePairs(node.node.payload, node.values)
    const result = await session.run(values)
    const validation = validateGlb(result.glb)
    if (!validation.ok) {
      throw new GeneratorRuntimeError(
        'output-invalid',
        `${validation.error.code}: ${validation.error.message}`,
      )
    }
    return {
      glb: result.glb,
      stats: validation.value.stats ?? result.stats,
      warnings: [...(result.warnings ?? []), ...validation.value.warnings],
    }
  }

  async dispose(): Promise<void> {
    const sessions = [...this.sessions.values()]
    this.sessions.clear()
    await Promise.allSettled(sessions.map((session) => session.dispose()))
    const client = this.client
    this.client = null
    if (client) await Promise.resolve(client.dispose()).catch(() => undefined)
  }
}

function signatureOf(node: ResolvedGeneratorNode): string {
  return JSON.stringify({
    key: node.key,
    assetPath: node.assetPath,
    node: node.node.index,
    source: node.node.payload.generator.sha256 ?? '',
    runtime: node.node.payload.generator.runtime?.version ?? '',
    values: Object.entries(node.values).sort(([left], [right]) => left.localeCompare(right)),
  })
}

function previewKey(node: ResolvedGeneratorNode): string {
  return generatorPreviewGroupKey(node.scenePath, node.entityId, node.nested)
}

function withoutPreview(
  previews: Record<string, GeneratorPreview[]>,
  node: ResolvedGeneratorNode,
): Record<string, GeneratorPreview[]> {
  const key = previewKey(node)
  const list = (previews[key] ?? []).filter(
    (preview) => !(preview.field === node.field && preview.node === node.node.index),
  )
  if (list.length === 0) {
    const next = { ...previews }
    delete next[key]
    return next
  }
  return { ...previews, [key]: list }
}

function withPreview(
  previews: Record<string, GeneratorPreview[]>,
  node: ResolvedGeneratorNode,
  object: THREE.Object3D,
  glb: ArrayBuffer,
): Record<string, GeneratorPreview[]> {
  const key = previewKey(node)
  const list = (previews[key] ?? []).filter(
    (preview) => !(preview.field === node.field && preview.node === node.node.index),
  )
  return {
    ...previews,
    [key]: [...list, { field: node.field, node: node.node.index, object, glb }],
  }
}

export interface GeneratorRuntimeOptions {
  instances: ResolvedGeneratorNode[]
  hostUrl?: string
  factory?: HostClientFactory
  cache?: GeneratorCache
}

export interface GeneratorRuntime {
  previews: Record<string, GeneratorPreview[]>
  statuses: Record<string, GeneratorRunStatus>
  retry: (key: string) => void
}

export function useGeneratorRuntime(options: GeneratorRuntimeOptions): GeneratorRuntime {
  const runnerRef = useRef<GeneratorHostRunner | null>(null)
  const [previews, setPreviews] = useState<Record<string, GeneratorPreview[]>>({})
  const [statuses, setStatuses] = useState<Record<string, GeneratorRunStatus>>({})
  const [retryTick, setRetryTick] = useState(0)
  const signaturesRef = useRef(new Map<string, string>())
  const runningRef = useRef(new Set<string>())

  useEffect(() => {
    const runner = new GeneratorHostRunner({
      src: options.hostUrl,
      factory: options.factory,
    })
    runnerRef.current = runner
    return () => {
      if (runnerRef.current === runner) runnerRef.current = null
      void runner.dispose()
    }
  }, [options.hostUrl, options.factory])

  const instanceSignature = options.instances.map(signatureOf).join('\n')
  const instanceSceneKey = options.instances.map((node) => node.scenePath).join('\n')

  useEffect(() => {
    const runner = runnerRef.current
    if (!runner) return
    let cancelled = false
    const pending: ResolvedGeneratorNode[] = []
    for (const node of options.instances) {
      const signature = signatureOf(node)
      const error = node.issues.find((issue) => issue.severity === 'error')
      if (error) {
        if (signaturesRef.current.get(node.key) !== signature) {
          signaturesRef.current.set(node.key, signature)
          setStatuses((prev) => ({
            ...prev,
            [node.key]: { state: 'error', error: error.message },
          }))
        }
        continue
      }
      if (signaturesRef.current.get(node.key) === signature) continue
      if (runningRef.current.has(node.key)) continue
      pending.push(node)
    }
    if (pending.length === 0) return
    setStatuses((prev) => {
      const next = { ...prev }
      for (const node of pending) next[node.key] = { state: 'queued' }
      return next
    })
    void (async () => {
      for (const node of pending) {
        if (cancelled) break
        const cache = options.cache
        const signature = signatureOf(node)
        runningRef.current.add(node.key)
        setStatuses((prev) => ({ ...prev, [node.key]: { state: 'running' } }))
        try {
          let cached: ArrayBuffer | null = null
          if (cache) {
            try {
              cached = await cache.read(node)
            } catch {
              cached = null
            }
          }
          if (cached) {
            try {
              const object = await loadGeneratorPreview(cached)
              if (cancelled) break
              setPreviews((prev) => withPreview(prev, node, object, cached))
              signaturesRef.current.set(node.key, signature)
              setStatuses((prev) => ({
                ...prev,
                [node.key]: { state: 'ready', cache: 'hit' },
              }))
              continue
            } catch {
              await cache?.remove(node).catch(() => undefined)
            }
          }

          const result = await runner.run(node)
          const object = await loadGeneratorPreview(result.glb)
          if (cancelled) break
          setPreviews((prev) => withPreview(prev, node, object, result.glb))
          signaturesRef.current.set(node.key, signature)
          let cacheState: GeneratorRunStatus['cache'] = 'unavailable'
          let cacheWarning: string | undefined
          if (cache) {
            try {
              await cache.write(node, result.glb)
              cacheState = 'written'
            } catch (error) {
              cacheState = 'error'
              cacheWarning = errorMessage(error)
            }
          }
          setStatuses((prev) => ({
            ...prev,
            [node.key]: {
              state: 'ready',
              ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
              ...(cacheState === undefined ? {} : { cache: cacheState }),
              ...(cacheWarning === undefined ? {} : { cacheWarning }),
            },
          }))
        } catch (error) {
          if (!cancelled) {
            signaturesRef.current.set(node.key, signature)
            setPreviews((prev) => withoutPreview(prev, node))
            setStatuses((prev) => ({
              ...prev,
              [node.key]: { state: 'error', error: errorMessage(error) },
            }))
          }
        } finally {
          runningRef.current.delete(node.key)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [instanceSignature, retryTick, options.hostUrl, options.factory, options.cache])

  useEffect(() => {
    const cache = options.cache
    if (!cache || options.instances.length === 0) return
    const byScene = new Map<string, ResolvedGeneratorNode[]>()
    for (const node of options.instances) {
      if (!node.scenePath) continue
      const nodes = byScene.get(node.scenePath) ?? []
      nodes.push(node)
      byScene.set(node.scenePath, nodes)
    }
    for (const [scenePath, nodes] of byScene) {
      void cache.prune(scenePath, nodes).catch(() => undefined)
    }
  }, [instanceSignature, instanceSceneKey, options.cache])

  return {
    previews,
    statuses,
    retry: (key: string) => {
      signaturesRef.current.delete(key)
      setStatuses((prev) => ({ ...prev, [key]: { state: 'idle' } }))
      setRetryTick((value) => value + 1)
    },
  }
}
