import { describe, expect, it } from 'vitest'
import { builtinBundle } from '../core/schema'
import { parseGeneratorGlb } from '../core/generator'
import { makeGeneratorGlb, sampleGeneratorPayload } from '../core/generator.fixtures'
import type { SceneDocument, SceneValidationContext } from '../core/scene'
import {
  ExoGeneratorCache,
  GeneratorCacheError,
  generatorCacheKey,
  generatorCachePath,
  type CacheFileClient,
} from './generator-cache'
import { resolveSceneGeneratorInstances, type ResolvedGeneratorNode } from './generator-instances'

function scene(): SceneDocument {
  return {
    id: 'scene_generator',
    requires: ['basic3d@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'basic3d:node' },
      { id: 'ring', type: 'basic3d:mesh', parent: 'root', props: { mesh: '/assets/ring.glb' } },
    ],
  }
}

function context(): SceneValidationContext {
  const doc = scene()
  const asset = parseGeneratorGlb(
    makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'ring' }]),
    '/assets/ring.glb',
  )
  asset.hash = 'asset-hash'
  return {
    builtin: builtinBundle(),
    schemas: {},
    scenes: { '/scenes/generator.scene.json': doc },
    assets: ['/assets/ring.glb'],
    generatorAssets: { '/assets/ring.glb': asset },
  }
}

function node(radius = 6): ResolvedGeneratorNode {
  const doc = scene()
  const ctx = context()
  ctx.scenes['/scenes/generator.scene.json'] = doc
  const result = resolveSceneGeneratorInstances(doc, ctx)[0]!
  return { ...result, values: { ...result.values, radius } }
}

class FakeCacheClient implements CacheFileClient {
  capabilities = { workspaceFiles: true }
  initialization = { permissions: ['workspace:files'] }
  files = new Map<string, ArrayBuffer>()
  directories = new Set<string>()

  async mkdir(path: string): Promise<unknown> {
    this.directories.add(path)
    return { path }
  }

  async writeFile(
    path: string,
    bytes: ArrayBuffer,
    options?: { create?: boolean; replace?: boolean },
  ): Promise<unknown> {
    if (options?.create && options.replace === false && this.files.has(path)) {
      throw { code: 'already-exists' }
    }
    this.files.set(path, bytes)
    return { path, version: 'v1' }
  }

  async deleteFile(path: string): Promise<unknown> {
    this.files.delete(path)
    return { path }
  }

  async readFile(path: string): Promise<{ bytes: ArrayBuffer }> {
    const bytes = this.files.get(path)
    if (!bytes) throw { code: 'not-found' }
    return { bytes }
  }

  async listDirectory(path: string): Promise<{
    entries: Array<{ path: string; kind: 'file' | 'directory' }>
  }> {
    const entries = [...this.files.keys()]
      .filter((file) => file.startsWith(`${path}/`))
      .map((file) => ({ path: file, kind: 'file' as const }))
    return { entries }
  }
}

describe('generator cache', () => {
  it('derives a different path when a value changes', async () => {
    const first = node(6)
    const second = node(7)
    expect(generatorCacheKey(first)).not.toBe(generatorCacheKey(second))
    expect(await generatorCachePath(first)).not.toBe(await generatorCachePath(second))
    expect(await generatorCachePath(first)).toMatch(
      /^\/\.tenon\/generators\/scenes\/generator\/ring-mesh-ring-[0-9a-f]{24}\.glb$/,
    )
  })

  it('changes the path when only the import map changes', async () => {
    const first = node()
    const second = node()
    second.node.payload.generator.imports = {
      three: 'https://unpkg.com/three@0.180.0/build/three.module.js',
    }
    expect(await generatorCachePath(first)).not.toBe(await generatorCachePath(second))
  })

  it('writes, reads, and removes a cached node', async () => {
    const client = new FakeCacheClient()
    const cache = new ExoGeneratorCache(client)
    expect(cache.available).toBe(true)
    const entry = node()
    const bytes = new Uint8Array([1, 2, 3]).buffer
    await cache.write(entry, bytes)
    expect(await cache.read(entry)).toBe(bytes)
    await cache.remove(entry)
    expect(await cache.read(entry)).toBeNull()
  })

  it('prunes stale files in the scene directory only', async () => {
    const client = new FakeCacheClient()
    const cache = new ExoGeneratorCache(client)
    const current = node(6)
    const stale = node(7)
    await cache.write(current, new Uint8Array([1]).buffer)
    await cache.write(stale, new Uint8Array([2]).buffer)
    expect(client.files.size).toBe(2)
    await cache.prune(current.scenePath, [current])
    expect(client.files.size).toBe(1)
    expect(client.files.has(await generatorCachePath(current))).toBe(true)
  })

  it('reports quota and size failures', async () => {
    const client = new FakeCacheClient()
    client.writeFile = async () => {
      throw { code: 'quota-exceeded' }
    }
    const cache = new ExoGeneratorCache(client)
    await expect(cache.write(node(), new ArrayBuffer(1))).rejects.toMatchObject({
      code: 'quota-exceeded',
    })
    await expect(cache.write(node(), new ArrayBuffer(1))).rejects.toBeInstanceOf(
      GeneratorCacheError,
    )
  })

  it('degrades when the permission or capability is absent', async () => {
    const client = new FakeCacheClient()
    client.initialization = { permissions: ['workspace:read'] }
    const cache = new ExoGeneratorCache(client)
    expect(cache.available).toBe(false)
    expect(await cache.read(node())).toBeNull()
    await expect(cache.write(node(), new ArrayBuffer(1))).rejects.toMatchObject({
      code: 'unavailable',
    })
  })
})
