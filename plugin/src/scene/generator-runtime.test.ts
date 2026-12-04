// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { builtinBundle } from '../core/schema'
import { validateCreateSession, type GeneratorDescriptor, type ValuePair } from '@tenon/protocol'
import { parseGeneratorGlb } from '../core/generator'
import { makeGeneratorGlb, sampleGeneratorPayload } from '../core/generator.fixtures'
import type { SceneDocument, SceneValidationContext } from '../core/scene'
import {
  resolveSceneGeneratorInstances,
  type ResolvedGeneratorNode,
} from './generator-instances'
import type { GeneratorCache } from './generator-cache'
import {
  GeneratorHostRunner,
  GeneratorRuntimeError,
  generatorDescriptor,
  generatorValuePairs,
  resolveGeneratorSource,
  sha256Hex,
  useGeneratorRuntime,
  type HostClientFactory,
} from './generator-runtime'

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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
  return {
    builtin: builtinBundle(),
    schemas: {},
    scenes: { '/scenes/generator.scene.json': doc },
    assets: ['/assets/ring.glb'],
    generatorAssets: { '/assets/ring.glb': asset },
  }
}

function instances() {
  const doc = scene()
  const ctx = context()
  ctx.scenes['/scenes/generator.scene.json'] = doc
  return resolveSceneGeneratorInstances(doc, ctx)
}

function nestedInstances(): ResolvedGeneratorNode[] {
  const target = scene()
  const level: SceneDocument = {
    id: 'scene_level',
    requires: ['basic3d@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'basic3d:node' },
      {
        id: 'ring',
        type: 'basic3d:mesh',
        parent: 'root',
        props: { mesh: '/assets/ring.glb' },
      },
      { id: 'generator_scene', scene: '/scenes/generator.scene.json', parent: 'root' },
    ],
  }
  const ctx = context()
  ctx.scenes['/scenes/generator.scene.json'] = target
  ctx.scenes['/levels/level01.scene.json'] = level
  return resolveSceneGeneratorInstances(level, ctx)
}

function fakeFactory(onRun?: (values: ValuePair[]) => void) {
  const sessions: Array<{
    run: (values: ValuePair[]) => Promise<{ glb: ArrayBuffer; warnings?: string[] }>
    dispose: () => Promise<void>
  }> = []
  const descriptors: GeneratorDescriptor[] = []
  const client = {
    createSession: vi.fn(async (descriptor: GeneratorDescriptor) => {
      descriptors.push(descriptor)
      const session = {
        run: vi.fn(async (values: ValuePair[]) => {
          onRun?.(values)
          return { glb: makeGeneratorGlb([]), warnings: [] }
        }),
        dispose: vi.fn(async () => undefined),
      }
      sessions.push(session)
      return session
    }),
    dispose: vi.fn(async () => undefined),
  }
  const factory: HostClientFactory = { create: () => client }
  return { factory, client, sessions, descriptors }
}


function fakeCache(initial?: ArrayBuffer) {
  let stored = initial ?? null
  const reads = vi.fn()
  const writes = vi.fn()
  const removes = vi.fn()
  const prunes = vi.fn()
  const cache: GeneratorCache = {
    read: async () => {
      reads()
      return stored
    },
    write: async (node, glb) => {
      writes(node, glb)
      stored = glb
    },
    remove: async (node) => {
      removes(node)
      stored = null
    },
    prune: async (scenePath, nodes) => {
      prunes(scenePath, nodes)
    },
  }
  return { cache, reads, writes, removes, prunes }
}

describe('generator host runtime', () => {
  it('resolves inline source and verifies its hash', async () => {
    const source = 'export function entry() { return null }'
    const payload = sampleGeneratorPayload()
    payload.generator.source = source
    payload.generator.sha256 = await sha256Hex(source)
    const resolved = await resolveGeneratorSource(payload)
    expect(resolved).toMatchObject({ text: source, kind: 'inline' })
    expect(resolved.sha256).toBe(await sha256Hex(source))

    payload.generator.sha256 = 'b'.repeat(64)
    await expect(resolveGeneratorSource(payload)).rejects.toMatchObject({ code: 'source-hash' })
  })

  it('maps a payload and values to a host descriptor and value pairs', async () => {
    const payload = sampleGeneratorPayload()
    const source = await resolveGeneratorSource(payload)
    const descriptor = generatorDescriptor(payload, source)
    expect(descriptor).toMatchObject({
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'entry',
      runtime: { name: 'three', version: '0.180.0' },
      source: { kind: 'inline' },
      imports: {
        three: 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js',
        'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/',
      },
    })
    const node = instances()[0]!
    expect(generatorValuePairs(node.node.payload, node.values)).toContainEqual(['radius', 6])
  })

  it('still attempts the host when imports are missing', async () => {
    const { factory, descriptors } = fakeFactory()
    const runner = new GeneratorHostRunner({ factory })
    const node = instances()[0]!
    const missing = {
      ...node,
      node: {
        ...node.node,
        payload: {
          ...node.node.payload,
          generator: { ...node.node.payload.generator, imports: undefined },
        },
      },
    }
    const result = await runner.run(missing)
    expect(result.glb.byteLength).toBeGreaterThan(0)
    expect(descriptors[0]?.imports).toEqual({})
  })

  it('preserves imports through the vendored host protocol', async () => {
    const payload = sampleGeneratorPayload()
    const descriptor = generatorDescriptor(payload, await resolveGeneratorSource(payload))
    const validation = validateCreateSession({
      type: 'createSession',
      requestId: 'request-1',
      generator: descriptor,
    })
    expect(validation.ok).toBe(true)
    if (validation.ok) {
      expect(validation.value.generator.imports).toEqual(descriptor.imports)
    }
  })

  it('runs through a fake host and reuses the session', async () => {
    const runs: ValuePair[][] = []
    const { factory, client, descriptors, sessions } = fakeFactory((values) => runs.push(values))
    const runner = new GeneratorHostRunner({ factory })
    const node = instances()[0]!
    const result = await runner.run(node)
    expect(result.glb.byteLength).toBeGreaterThan(0)
    expect(descriptors).toHaveLength(1)
    expect(descriptors[0]?.source.text).toContain('export function entry')
    expect(runs[0]).toContainEqual(['radius', 6])

    await runner.run({ ...node, values: { ...node.values, radius: 7 } })
    expect(client.createSession).toHaveBeenCalledTimes(1)
    expect(sessions).toHaveLength(1)
    expect(runs[1]).toContainEqual(['radius', 7])

    const changedImports = {
      ...node,
      node: {
        ...node.node,
        payload: {
          ...node.node.payload,
          generator: {
            ...node.node.payload.generator,
            imports: {
              three: 'https://unpkg.com/three@0.180.0/build/three.module.js',
            },
          },
        },
      },
    }
    await runner.run(changedImports)
    expect(client.createSession).toHaveBeenCalledTimes(2)

    await runner.dispose()
    expect(client.dispose).toHaveBeenCalledTimes(1)
    expect(sessions[0]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('reports invalid output instead of returning it', async () => {
    const factory: HostClientFactory = {
      create: () => ({
        createSession: async () => ({
          run: async () => ({ glb: new Uint8Array([1, 2, 3]).buffer }),
          dispose: async () => undefined,
        }),
        dispose: async () => undefined,
      }),
    }
    const runner = new GeneratorHostRunner({ factory })
    await expect(runner.run(instances()[0]!)).rejects.toBeInstanceOf(GeneratorRuntimeError)
  })

  it('auto-runs instances and exposes a preview', async () => {
    const { factory } = fakeFactory()
    const { result } = renderHook(() =>
      useGeneratorRuntime({ instances: instances(), factory }),
    )
    await waitFor(() =>
      expect(result.current.statuses['ring:mesh:0']?.state).toBe('ready'),
    )
    expect(result.current.previews.ring).toHaveLength(1)
    expect(result.current.previews.ring[0]?.node).toBe(0)
  })

  it('reports a failed run and keeps no preview', async () => {
    const factory: HostClientFactory = {
      create: () => ({
        createSession: async () => ({
          run: async () => {
            throw new Error('host unavailable')
          },
          dispose: async () => undefined,
        }),
        dispose: async () => undefined,
      }),
    }
    const { result } = renderHook(() =>
      useGeneratorRuntime({ instances: instances(), factory }),
    )
    await waitFor(() =>
      expect(result.current.statuses['ring:mesh:0']?.state).toBe('error'),
    )
    expect(result.current.statuses['ring:mesh:0']?.error).toContain('host unavailable')
    expect(result.current.previews.ring).toBeUndefined()
  })


  it('loads a cache hit without creating a host session', async () => {
    const factory: HostClientFactory = {
      create: () => ({
        createSession: async () => {
          throw new Error('host should not run')
        },
        dispose: async () => undefined,
      }),
    }
    const { cache, reads, writes, prunes } = fakeCache(makeGeneratorGlb([]))
    const { result } = renderHook(() =>
      useGeneratorRuntime({ instances: instances(), factory, cache }),
    )
    await waitFor(() =>
      expect(result.current.statuses['ring:mesh:0']?.state).toBe('ready'),
    )
    expect(result.current.statuses['ring:mesh:0']?.cache).toBe('hit')
    expect(result.current.previews.ring).toHaveLength(1)
    expect(reads).toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
    expect(prunes).toHaveBeenCalled()
  })

  it('prunes the cache for each scene that owns resolved nodes', async () => {
    const { factory } = fakeFactory()
    const { cache, prunes } = fakeCache()
    const { result } = renderHook(() =>
      useGeneratorRuntime({ instances: nestedInstances(), factory, cache }),
    )
    await waitFor(() =>
      expect(result.current.statuses['/scenes/generator.scene.json:ring:mesh:0']?.state).toBe(
        'ready',
      ),
    )
    await waitFor(() => {
      expect(prunes.mock.calls.map((call) => call[0])).toEqual(
        expect.arrayContaining([
          '/levels/level01.scene.json',
          '/scenes/generator.scene.json',
        ]),
      )
    })
    const hostPrune = prunes.mock.calls.find(
      (call) => call[0] === '/levels/level01.scene.json',
    )!
    const nestedPrune = prunes.mock.calls.find(
      (call) => call[0] === '/scenes/generator.scene.json',
    )!
    expect(
      hostPrune[1].every((node: ResolvedGeneratorNode) => !node.nested),
    ).toBe(true)
    expect(
      nestedPrune[1].every((node: ResolvedGeneratorNode) => node.nested),
    ).toBe(true)
  })

  it('writes a cache entry after a host run and reports it', async () => {
    const { factory } = fakeFactory()
    const { cache, writes } = fakeCache()
    const { result } = renderHook(() =>
      useGeneratorRuntime({ instances: instances(), factory, cache }),
    )
    await waitFor(() =>
      expect(result.current.statuses['ring:mesh:0']?.state).toBe('ready'),
    )
    expect(result.current.statuses['ring:mesh:0']?.cache).toBe('written')
    expect(writes).toHaveBeenCalled()
  })

  it('keeps the preview when a cache write fails', async () => {
    const { factory } = fakeFactory()
    const { cache, writes } = fakeCache()
    cache.write = async () => {
      throw { code: 'quota-exceeded', message: 'cache full' }
    }
    writes.mockClear()
    const { result } = renderHook(() =>
      useGeneratorRuntime({ instances: instances(), factory, cache }),
    )
    await waitFor(() =>
      expect(result.current.statuses['ring:mesh:0']?.state).toBe('ready'),
    )
    expect(result.current.statuses['ring:mesh:0']?.cache).toBe('error')
    expect(result.current.statuses['ring:mesh:0']?.cacheWarning).toContain('quota-exceeded')
    expect(result.current.previews.ring).toHaveLength(1)
  })

  it('disposes the client when the editor unmounts', async () => {
    const { factory, client } = fakeFactory()
    const { unmount } = renderHook(() =>
      useGeneratorRuntime({ instances: instances(), factory }),
    )
    await waitFor(() => expect(client.createSession).toHaveBeenCalled())
    unmount()
    await waitFor(() => expect(client.dispose).toHaveBeenCalled())
  })
})
