import { describe, expect, it } from 'vitest'
import { builtinBundle } from '../core/schema'
import { parseGeneratorGlb } from '../core/generator'
import { makeGeneratorGlb, sampleGeneratorPayload } from '../core/generator.fixtures'
import {
  resolveEntityGeneratorInstances,
  resolveSceneGeneratorInstances,
} from './generator-instances'
import type { SceneDocument, SceneValidationContext } from '../core/scene'

function generatorScene(): SceneDocument {
  return {
    id: 'scene_generator',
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
    ],
  }
}

function context(scene: SceneDocument): SceneValidationContext {
  const asset = parseGeneratorGlb(
    makeGeneratorGlb([
      { payload: sampleGeneratorPayload(), name: 'floorRing' },
      { payload: sampleGeneratorPayload(), name: 'roof' },
    ]),
    '/assets/ring.glb',
  )
  return {
    builtin: builtinBundle(),
    schemas: {},
    scenes: { '/scenes/generator.scene.json': scene },
    assets: ['/assets/ring.glb'],
    generatorAssets: { '/assets/ring.glb': asset },
  }
}

describe('resolveEntityGeneratorInstances', () => {
  it('uses payload values when the scene has no entry', () => {
    const scene = generatorScene()
    const nodes = resolveEntityGeneratorInstances(scene.entities[1]!, scene, context(scene))
    expect(nodes).toHaveLength(2)
    expect(nodes[0]?.key).toBe('ring:mesh:0')
    expect(nodes[0]?.values.radius).toBe(6)
    expect(nodes[0]?.entry).toBeUndefined()
    expect(nodes[0]?.issues).toEqual([])
    expect(nodes[0]?.nested).toBe(false)
  })

  it('uses full scene values and matches by node name', () => {
    const scene = generatorScene()
    const asset = sampleGeneratorPayload()
    scene.entities[1]!.generators = {
      mesh: {
        nodes: [
          { node: 2, name: 'roof', values: { ...asset.parameters.values, radius: 3 } },
          { node: 0, name: 'floorRing', values: { ...asset.parameters.values, radius: 7 } },
        ],
      },
    }
    const nodes = resolveEntityGeneratorInstances(scene.entities[1]!, scene, context(scene))
    expect(nodes.map((node) => node.node.name)).toEqual(['floorRing', 'roof'])
    expect(nodes[0]?.values.radius).toBe(7)
    expect(nodes[1]?.values.radius).toBe(3)
  })

  it('ignores generator values on a scene instance entity itself', () => {
    const scene = generatorScene()
    const instance: SceneDocument = {
      id: 'scene_instance',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'child', scene: '/scenes/generator.scene.json', parent: 'root' },
      ],
    }
    expect(resolveEntityGeneratorInstances(instance.entities[1]!, instance, context(instance))).toEqual([])
  })

  it('resolves generator nodes from the scene values of a referenced scene', () => {
    const target = generatorScene()
    target.entities[1]!.generators = {
      mesh: {
        nodes: [
          {
            node: 0,
            name: 'floorRing',
            values: { ...sampleGeneratorPayload().parameters.values, radius: 8 },
          },
        ],
      },
    }
    const instance: SceneDocument = {
      id: 'scene_level',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'ring_scene', scene: '/scenes/generator.scene.json', parent: 'root' },
      ],
    }
    const ctx = context(instance)
    ctx.scenes['/levels/level01.scene.json'] = instance
    ctx.scenes['/scenes/generator.scene.json'] = target

    const nodes = resolveSceneGeneratorInstances(instance, ctx)

    expect(nodes).toHaveLength(2)
    const ring = nodes.find((node) => node.node.name === 'floorRing')!
    expect(ring.entityId).toBe('ring')
    expect(ring.scenePath).toBe('/scenes/generator.scene.json')
    expect(ring.values.radius).toBe(8)
    expect(ring.nested).toBe(true)
    expect(ring.key).toBe('/scenes/generator.scene.json:ring:mesh:0')
  })

  it('resolves a referenced scene once when it is instanced twice', () => {
    const target = generatorScene()
    const instance: SceneDocument = {
      id: 'scene_level',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'ring_a', scene: '/scenes/generator.scene.json', parent: 'root' },
        { id: 'ring_b', scene: '/scenes/generator.scene.json', parent: 'root' },
      ],
    }
    const ctx = context(instance)
    ctx.scenes['/levels/level01.scene.json'] = instance
    ctx.scenes['/scenes/generator.scene.json'] = target

    const nodes = resolveSceneGeneratorInstances(instance, ctx)

    expect(nodes).toHaveLength(2)
    expect(nodes.every((node) => node.nested)).toBe(true)
    expect(new Set(nodes.map((node) => node.key)).size).toBe(2)
  })
})
