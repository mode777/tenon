import { sha256Hex } from '../core/hash'
import { sortedGeneratorImports } from '../core/generator'
import type { ResolvedGeneratorNode } from './generator-instances'

export interface GeneratorCache {
  read(node: ResolvedGeneratorNode): Promise<ArrayBuffer | null>
  write(node: ResolvedGeneratorNode, glb: ArrayBuffer): Promise<void>
  remove(node: ResolvedGeneratorNode): Promise<void>
  prune(scenePath: string, nodes: ResolvedGeneratorNode[]): Promise<void>
}

export interface CacheFileClient {
  capabilities?: { workspaceFiles?: boolean; write?: boolean }
  initialization?: { permissions: string[] }
  mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>
  writeFile(
    path: string,
    bytes: ArrayBuffer,
    options?: { create?: boolean; replace?: boolean },
  ): Promise<unknown>
  deleteFile(path: string): Promise<unknown>
  readFile(path: string, encoding: 'binary'): Promise<{ bytes: ArrayBuffer }>
  listDirectory(
    path: string,
    options?: { cursor?: string },
  ): Promise<{
    entries: Array<{ path: string; kind: 'file' | 'directory' }>
    nextCursor?: string
  }>
}

export class GeneratorCacheError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'GeneratorCacheError'
  }
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined
}

function safeSegment(value: string): string {
  const clean = value.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+$/, '_')
  return clean.slice(0, 96) || 'value'
}

function sceneSegments(scenePath: string): string[] {
  const clean = scenePath.replaceAll('\\', '/').replace(/^\/+/, '').replace(/\.scene\.json$/i, '')
  return clean
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
    .map(safeSegment)
}

export function generatorCacheKey(node: ResolvedGeneratorNode): string {
  return JSON.stringify({
    asset: node.asset.hash ?? node.assetPath,
    node: node.node.index,
    name: node.node.name ?? '',
    values: Object.entries(node.values).sort(([left], [right]) => left.localeCompare(right)),
    source: node.node.payload.generator.sha256 ?? '',
    runtime: node.node.payload.generator.runtime?.version ?? '',
    imports: sortedGeneratorImports(node.node.payload.generator.imports),
  })
}

export async function generatorCachePath(node: ResolvedGeneratorNode): Promise<string> {
  const hash = (await sha256Hex(generatorCacheKey(node))).slice(0, 24)
  const scene = sceneSegments(node.scenePath).join('/') || 'unknown-scene'
  const nodeName = safeSegment(node.node.name ?? `node${node.node.index}`)
  return `/.tenon/generators/${scene}/${safeSegment(node.entityId)}-${safeSegment(
    node.field,
  )}-${nodeName}-${hash}.glb`
}

function sceneDirectory(scenePath: string): string {
  return `/.tenon/generators/${sceneSegments(scenePath).join('/') || 'unknown-scene'}`
}

export class ExoGeneratorCache implements GeneratorCache {
  constructor(private readonly client: CacheFileClient) {}

  get available(): boolean {
    return (
      this.client.capabilities?.workspaceFiles === true &&
      this.client.capabilities?.write !== false &&
      this.client.initialization?.permissions.includes('workspace:files') === true
    )
  }

  async read(node: ResolvedGeneratorNode): Promise<ArrayBuffer | null> {
    if (!this.available) return null
    try {
      const content = await this.client.readFile(await generatorCachePath(node), 'binary')
      return content.bytes
    } catch {
      return null
    }
  }

  async write(node: ResolvedGeneratorNode, glb: ArrayBuffer): Promise<void> {
    if (!this.available) {
      throw new GeneratorCacheError('unavailable', 'This shell cannot write the generator cache.')
    }
    const path = await generatorCachePath(node)
    const directory = path.slice(0, path.lastIndexOf('/'))
    try {
      await this.client.mkdir(directory, { recursive: true })
      await this.client.writeFile(path, glb, { create: true, replace: false })
    } catch (error) {
      const code = errorCode(error)
      if (code === 'already-exists') return
      if (code === 'too-large' || code === 'quota-exceeded') {
        throw new GeneratorCacheError(
          code,
          code === 'too-large'
            ? 'The generator bake exceeds the cache file limit.'
            : 'The generator cache is full.',
        )
      }
      throw new GeneratorCacheError(
        'write-failed',
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  async remove(node: ResolvedGeneratorNode): Promise<void> {
    if (!this.available) return
    try {
      await this.client.deleteFile(await generatorCachePath(node))
    } catch {
      // Missing or already-deleted cache entries are harmless.
    }
  }

  async prune(scenePath: string, nodes: ResolvedGeneratorNode[]): Promise<void> {
    if (!this.available) return
    const directory = sceneDirectory(scenePath)
    const expected = new Set(await Promise.all(nodes.map((node) => generatorCachePath(node))))
    try {
      let cursor: string | undefined
      do {
        const page = await this.client.listDirectory(
          directory,
          cursor === undefined ? undefined : { cursor },
        )
        for (const entry of page.entries) {
          if (entry.kind !== 'file' || !entry.path.toLowerCase().endsWith('.glb')) continue
          if (expected.has(entry.path)) continue
          await this.client.deleteFile(entry.path).catch(() => undefined)
        }
        cursor = page.nextCursor
      } while (cursor !== undefined)
    } catch {
      // A missing cache directory or a read-only workspace is a normal cache miss.
    }
  }
}
