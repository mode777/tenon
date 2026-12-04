import { describe, expect, it } from 'vitest'
import { builtinBundle, type SchemaBundle } from './schema'
import { parseGeneratorGlb } from './generator'
import { makeGeneratorGlb, sampleGeneratorPayload } from './generator.fixtures'
import {
  addEntity,
  addPromotion,
  addSceneInstance,
  addSlot,
  composeTransforms,
  createEmptyScene,
  deleteEntity,
  directChildren,
  duplicateEntity,
  effectiveForType,
  entityProperties,
  expandScene,
  moveEntity,
  normalizeTransform,
  parseSceneText,
  reachableScenes,
  referenceEscapesWorkspace,
  resolveScenePath,
  sceneSurface,
  sceneToText,
  setEntityParent,
  setEntityProp,
  validateScene,
  type SceneDocument,
  type SceneValidationContext,
} from './scene'

function gameSchema(): SchemaBundle {
  return {
    id: 'com.example.game',
    version: '1.0.0',
    namespace: 'game',
    definitions: {
      'game:train': {
        fields: { speed: { type: 'float', default: 0 } },
      },
      'game:engine': {
        fields: { power: { type: 'float', default: 1 } },
      },
      'game:button': {
        fields: {
          label: { type: 'string', default: 'Press' },
          target: { type: 'entityRef', scope: 'host', default: null },
        },
        events: { pressed: {} },
      },
    },
  }
}

function context(scenes: Record<string, SceneDocument> = {}): SceneValidationContext {
  return {
    builtin: builtinBundle(),
    schemas: { game: gameSchema() },
    scenes,
    assets: ['/assets/cube.glb'],
  }
}

function trainScene(): SceneDocument {
  return {
    id: 'scene_train',
    requires: ['basic3d@1.0.0', 'game@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'game:train', transform: { position: [0, 1, 0] } },
      { id: 'engine', type: 'game:engine', parent: 'root', props: { power: 1 } },
      { id: 'button_anchor', type: 'basic3d:node', parent: 'root' },
    ],
    promotes: {
      power: { entity: 'engine', field: 'power' },
    },
    slots: {
      button_0: { entity: 'button_anchor' },
    },
  }
}

function levelScene(): SceneDocument {
  return {
    id: 'scene_level',
    requires: ['basic3d@1.0.0', 'game@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'basic3d:node' },
      {
        id: 'train_1',
        scene: '../scenes/train.scene.json',
        parent: 'root',
        transform: { position: [3, 0, 0] },
        props: { power: 2 },
      },
      { id: 'button_1', type: 'game:button', parent: 'train_1', slot: 'button_0' },
    ],
  }
}

function generatorValues(radius = 6): Record<string, string | number | boolean> {
  const payload = sampleGeneratorPayload()
  return { ...payload.parameters.values, radius }
}

function generatorContext(
  payloads: Array<{ payload: ReturnType<typeof sampleGeneratorPayload>; name?: string }> = [
    { payload: sampleGeneratorPayload(), name: 'floorRing' },
    { payload: sampleGeneratorPayload(), name: 'roof' },
  ],
  asset = '/assets/ring.glb',
): SceneValidationContext {
  return {
    ...context(),
    assets: [asset],
    generatorAssets: {
      [asset]: parseGeneratorGlb(makeGeneratorGlb(payloads), asset),
    },
  }
}

function generatorScene(
  generators?: SceneDocument['entities'][number]['generators'],
): SceneDocument {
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
        ...(generators === undefined ? {} : { generators }),
      },
    ],
  }
}

describe('generator values', () => {
  it('validates a multi-node generator envelope', () => {
    const scene = generatorScene({
      mesh: {
        nodes: [
          { node: 0, name: 'floorRing', values: generatorValues(7) },
          { node: 2, name: 'roof', values: generatorValues(3) },
        ],
      },
    })
    const result = validateScene(scene, generatorContext(), '/scenes/generator.scene.json')
    expect(result.errors).toBe(0)
    expect(result.issues).toEqual([])
  })

  it('warns when a generator node has no scene values', () => {
    const scene = generatorScene({
      mesh: {
        nodes: [{ node: 0, name: 'floorRing', values: generatorValues() }],
      },
    })
    const issues = validateScene(scene, generatorContext(), '/scenes/generator.scene.json').issues
    expect(issues.some((issue) => issue.code === 'generator-node-unstored')).toBe(true)
  })

  it('rejects non-assetRef keys, scene instances, and missing assets', () => {
    const nonAsset: SceneDocument = {
      id: 'scene_bad_key',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        {
          id: 'ring',
          type: 'basic3d:mesh',
          parent: 'root',
          props: { mesh: '/assets/ring.glb' },
          generators: { visible: { nodes: [] } },
        },
      ],
    }
    expect(
      validateScene(nonAsset, generatorContext(), '/scenes/bad.scene.json').issues.some(
        (issue) => issue.code === 'generator-field',
      ),
    ).toBe(true)

    const instance: SceneDocument = {
      id: 'scene_instance',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        {
          id: 'child',
          scene: '/scenes/generator.scene.json',
          parent: 'root',
          generators: { mesh: { nodes: [] } },
        },
      ],
    }
    expect(
      validateScene(instance, generatorContext(), '/scenes/instance.scene.json').issues.some(
        (issue) => issue.code === 'generator-scene-instance',
      ),
    ).toBe(true)

    const missing = generatorScene({
      mesh: { nodes: [{ node: 0, values: generatorValues() }] },
    })
    expect(
      validateScene(
        missing,
        { ...context(), assets: ['/assets/other.glb'] },
        '/scenes/missing.scene.json',
      ).issues.some((issue) => issue.code === 'generator-asset-missing'),
    ).toBe(true)
  })

  it('rejects a GLB without generator nodes and invalid values', () => {
    const scene = generatorScene({
      mesh: { nodes: [{ node: 0, name: 'floorRing', values: generatorValues(99) }] },
    })
    const parsed = parseGeneratorGlb(
      makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'floorRing' }]),
      '/assets/ring.glb',
    )
    const invalid = validateScene(
      scene,
      {
        ...context(),
        assets: ['/assets/ring.glb'],
        generatorAssets: { '/assets/ring.glb': parsed },
      },
      '/scenes/invalid.scene.json',
    )
    expect(invalid.issues.some((issue) => issue.code === 'generator-value')).toBe(true)

    const plain = parseGeneratorGlb(makeGeneratorGlb([]), '/assets/ring.glb')
    const notGenerator = validateScene(
      generatorScene({ mesh: { nodes: [{ node: 0, values: generatorValues() }] } }),
      {
        ...context(),
        assets: ['/assets/ring.glb'],
        generatorAssets: { '/assets/ring.glb': plain },
      },
      '/scenes/plain.scene.json',
    )
    expect(
      notGenerator.issues.some((issue) => issue.code === 'generator-asset-not-generator'),
    ).toBe(true)
  })

  it('rejects duplicate and mismatched node entries', () => {
    const duplicate = generatorScene({
      mesh: {
        nodes: [
          { node: 0, name: 'floorRing', values: generatorValues() },
          { node: 0, name: 'floorRing', values: generatorValues() },
        ],
      },
    })
    expect(
      validateScene(duplicate, generatorContext(), '/scenes/duplicate.scene.json').issues.some(
        (issue) => issue.code === 'generator-node-duplicate',
      ),
    ).toBe(true)

    const mismatch = generatorScene({
      mesh: { nodes: [{ node: 0, name: 'roof', values: generatorValues() }] },
    })
    expect(
      validateScene(mismatch, generatorContext(), '/scenes/mismatch.scene.json').issues.some(
        (issue) => issue.code === 'generator-node-mismatch',
      ),
    ).toBe(true)
  })

  it('round-trips the generators envelope', () => {
    const scene = generatorScene({
      mesh: {
        nodes: [{ node: 0, name: 'floorRing', values: generatorValues(7) }],
      },
    })
    const text = sceneToText(scene)
    expect(parseSceneText(text).entities[1]?.generators?.mesh.nodes[0]?.values.radius).toBe(7)
  })
})

describe('external references', () => {
  it('resolves workspace-absolute and scene-relative paths', () => {
    const scenePath = '/scenes/one.scene.json'
    expect(resolveScenePath('/assets/cube.glb', scenePath)).toBe('/assets/cube.glb')
    expect(resolveScenePath('cube.glb', scenePath)).toBe('/scenes/cube.glb')
    expect(resolveScenePath('../assets/cube.glb', scenePath)).toBe('/assets/cube.glb')
    expect(referenceEscapesWorkspace('../assets/cube.glb', scenePath)).toBe(false)
    expect(referenceEscapesWorkspace('../../assets/cube.glb', scenePath)).toBe(true)
  })

  it('collects reachable scene documents once and stops at cycles', () => {
    const train = trainScene()
    const level = levelScene()
    const cyclicTrain: SceneDocument = {
      ...train,
      entities: [
        ...train.entities,
        {
          id: 'level_back',
          scene: '../levels/level01.scene.json',
          parent: 'root',
        },
      ],
    }
    const scenes = {
      '/scenes/train.scene.json': cyclicTrain,
      '/levels/level01.scene.json': level,
    }

    expect(
      reachableScenes(level, scenes, '/levels/level01.scene.json').map(
        (entry) => entry.path,
      ),
    ).toEqual(['/levels/level01.scene.json', '/scenes/train.scene.json'])
  })

  it('validates scene-relative asset and scene references', () => {
    const assetScene: SceneDocument = {
      id: 'scene_assets',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        {
          id: 'mesh',
          type: 'basic3d:mesh',
          parent: 'root',
          props: { mesh: '../assets/cube.glb' },
        },
      ],
    }
    expect(
      validateScene(assetScene, context(), '/scenes/assets.scene.json').errors,
    ).toBe(0)
    const level = levelScene()
    expect(
      validateScene(
        level,
        context({ '/scenes/train.scene.json': trainScene() }),
        '/levels/level01.scene.json',
      ).errors,
    ).toBe(0)
  })
})

describe('scene document', () => {
  it('creates and round-trips the default scene', () => {
    const scene = createEmptyScene()
    expect(scene.requires).toEqual(['basic3d@1.0.0'])
    expect(scene.entities).toEqual([{ id: 'root', type: 'basic3d:node' }])
    expect(parseSceneText(sceneToText(scene))).toEqual(scene)
  })

  it('validates a clean scene without errors', () => {
    const train = trainScene()
    const level = levelScene()
    const ctx = context({ '/scenes/train.scene.json': train })
    expect(validateScene(train, ctx, '/scenes/train.scene.json').errors).toBe(0)
    expect(validateScene(level, ctx, '/levels/level01.scene.json').errors).toBe(0)
  })

  it('rejects abstract types and missing hierarchy parents', () => {
    const scene: SceneDocument = {
      id: 'scene_broken',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:renderable' },
        { id: 'child', type: 'basic3d:node', parent: 'missing' },
      ],
    }
    const codes = validateScene(scene, context()).issues.map((issue) => issue.code)
    expect(codes).toContain('abstract-instance')
    expect(codes).toContain('missing-parent')
  })

  it('detects hierarchy cycles and duplicate IDs', () => {
    const scene: SceneDocument = {
      id: 'scene_broken',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'a', type: 'basic3d:node', parent: 'b' },
        { id: 'b', type: 'basic3d:node', parent: 'a' },
        { id: 'a', type: 'basic3d:node', parent: 'root' },
      ],
    }
    const codes = validateScene(scene, context()).issues.map((issue) => issue.code)
    expect(codes).toContain('duplicate-entity-id')
    expect(codes).toContain('hierarchy-cycle')
  })

  it('validates transforms and values', () => {
    const scene: SceneDocument = {
      id: 'scene_broken',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        {
          id: 'root',
          type: 'basic3d:node',
          transform: { position: [0, 1] as unknown as [number, number, number] },
        },
        {
          id: 'mesh',
          type: 'basic3d:mesh',
          parent: 'root',
          props: { mesh: 'assets/missing.glb', visible: 'yes' },
        },
      ],
    }
    const issues = validateScene(scene, context()).issues
    expect(issues.some((issue) => issue.code === 'transform-component')).toBe(true)
    expect(issues.some((issue) => issue.code === 'prop-value')).toBe(true)
    expect(issues.some((issue) => issue.code === 'asset-ref')).toBe(true)
    expect(issues.some((issue) => issue.code === 'required-prop')).toBe(false)
  })

  it('reports missing required properties', () => {
    const scene: SceneDocument = {
      id: 'scene_broken',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'mesh', type: 'basic3d:mesh', parent: 'root' },
      ],
    }
    expect(
      validateScene(scene, context()).issues.some((issue) => issue.code === 'required-prop'),
    ).toBe(true)
  })
})

describe('scene composition', () => {
  it('promotes direct child fields and exposes slots', () => {
    const train = trainScene()
    const surface = sceneSurface(train, context())
    expect(surface.fields.map((field) => field.name).sort()).toEqual(['power', 'speed'])
    expect(surface.issues).toEqual([])
    expect(Object.keys(train.slots ?? {})).toEqual(['button_0'])
  })

  it('rejects deep promotions', () => {
    const train = trainScene()
    train.entities.push({ id: 'deep', type: 'game:engine', parent: 'engine' })
    train.promotes = { deepPower: { entity: 'deep', field: 'power' } }
    expect(
      validateScene(train, context()).issues.some((issue) => issue.code === 'promotion-direct-child'),
    ).toBe(true)
  })

  it('checks scene instance overrides against the public surface', () => {
    const train = trainScene()
    const level = levelScene()
    level.entities[1].props = { power: 2, speed: 4, internal: 1 }
    const codes = validateScene(
      level,
      context({ '/scenes/train.scene.json': train }),
      '/levels/level01.scene.json',
    ).issues.map((issue) => issue.code)
    expect(codes.filter((code) => code === 'scene-instance-prop')).toHaveLength(1)
  })

  it('requires attachments to use a declared slot', () => {
    const train = trainScene()
    const level = levelScene()
    level.entities[2].slot = 'missing'
    const issues = validateScene(
      level,
      context({ '/scenes/train.scene.json': train }),
      '/levels/level01.scene.json',
    ).issues
    expect(issues.some((issue) => issue.code === 'attachment-slot')).toBe(true)
  })

  it('rejects an entity parented to a scene instance without a slot', () => {
    const train = trainScene()
    const level = levelScene()
    delete level.entities[2].slot
    const issues = validateScene(
      level,
      context({ '/scenes/train.scene.json': train }),
      '/levels/level01.scene.json',
    ).issues
    expect(issues.some((issue) => issue.code === 'attachment-slot')).toBe(true)
  })

  it('detects scene reference cycles', () => {
    const a: SceneDocument = {
      id: 'scene_a',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'b', scene: 'b.scene.json', parent: 'root' },
      ],
    }
    const b: SceneDocument = {
      id: 'scene_b',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'a', scene: 'a.scene.json', parent: 'root' },
      ],
    }
    const issues = validateScene(
      a,
      context({
        '/scenes/a.scene.json': a,
        '/scenes/b.scene.json': b,
      }),
      '/scenes/a.scene.json',
    ).issues
    expect(issues.some((issue) => issue.code === 'scene-cycle')).toBe(true)
  })

  it('validates required schema versions', () => {
    const scene = createEmptyScene()
    scene.requires = ['basic3d@0.1.0']
    expect(
      validateScene(scene, context()).issues.some(
        (issue) => issue.code === 'scene-requirement-version',
      ),
    ).toBe(true)
  })
})

describe('scene editing', () => {
  it('adds, reparents, duplicates, and deletes entities', () => {
    const scene = createEmptyScene()
    const added = addEntity(scene, 'basic3d:node')
    expect(added.id).toBe('node_1')
    const moved = setEntityParent(added.scene, added.id, 'root')
    expect(moved.entities.find((entity) => entity.id === added.id)?.parent).toBe('root')
    const duplicated = duplicateEntity(moved, added.id)
    expect(duplicated.id).not.toBe(added.id)
    const deleted = deleteEntity(duplicated.scene, added.id)
    expect(deleted.entities.some((entity) => entity.id === added.id)).toBe(false)
    expect(deleted.entities.some((entity) => entity.id === duplicated.id)).toBe(true)
  })

  it('adds scene instances and slots', () => {
    const scene = createEmptyScene()
    const withInstance = addSceneInstance(scene, 'scenes/train.scene.json')
    expect(withInstance.scene.entities.at(-1)).toMatchObject({
      scene: '/scenes/train.scene.json',
      parent: 'root',
    })
    const withSlot = addSlot(withInstance.scene, 'button_0', withInstance.id)
    expect(withSlot.slots?.button_0).toEqual({ entity: withInstance.id })
  })

  it('moves an entity with its subtree to a sibling position', () => {
    const scene: SceneDocument = {
      id: 'scene_move',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        {
          id: 'a',
          type: 'basic3d:node',
          parent: 'root',
          transform: { position: [1, 2, 3] },
        },
        { id: 'a_child', type: 'basic3d:node', parent: 'a' },
        { id: 'b', type: 'basic3d:node', parent: 'root' },
        { id: 'c', type: 'basic3d:node', parent: 'root' },
      ],
    }
    const moved = moveEntity(scene, 'a', 'root', { afterId: 'c' })
    expect(moved.entities.map((entity) => entity.id)).toEqual([
      'root',
      'b',
      'c',
      'a',
      'a_child',
    ])
    expect(moved.entities.find((entity) => entity.id === 'a')?.transform).toEqual({
      position: [1, 2, 3],
    })
    expect(scene.entities.map((entity) => entity.id)).toEqual([
      'root',
      'a',
      'a_child',
      'b',
      'c',
    ])
    expect(moveEntity(scene, 'a', 'root', { beforeId: 'b' })).toBe(scene)
    expect(moveEntity(scene, 'c', 'root')).toBe(scene)
  })

  it('reparents without keeping a stale slot and preserves a reordered slot', () => {
    const scene: SceneDocument = {
      id: 'scene_slots',
      requires: ['basic3d@1.0.0'],
      root: 'root',
      entities: [
        { id: 'root', type: 'basic3d:node' },
        { id: 'train', scene: 'train.scene.json', parent: 'root' },
        { id: 'first', type: 'basic3d:node', parent: 'train', slot: 'seat_0' },
        { id: 'second', type: 'basic3d:node', parent: 'train', slot: 'seat_1' },
        { id: 'door', type: 'basic3d:node', parent: 'root' },
      ],
    }
    const reordered = moveEntity(scene, 'second', 'train', { beforeId: 'first' })
    expect(reordered.entities.find((entity) => entity.id === 'second')).toMatchObject({
      parent: 'train',
      slot: 'seat_1',
    })
    expect(directChildren(reordered, 'train').map((entity) => entity.id)).toEqual([
      'second',
      'first',
    ])

    const reparented = moveEntity(reordered, 'second', 'root')
    expect(reparented.entities.find((entity) => entity.id === 'second')).toMatchObject({
      parent: 'root',
    })
    expect(reparented.entities.find((entity) => entity.id === 'second')?.slot).toBeUndefined()
    expect(reparented.entities.at(-1)?.id).toBe('second')

    const attached = moveEntity(reordered, 'door', 'train', { slot: 'seat_0' })
    expect(attached.entities.find((entity) => entity.id === 'door')).toMatchObject({
      parent: 'train',
      slot: 'seat_0',
    })
  })

  it('rejects invalid entity moves', () => {
    const scene = createEmptyScene()
    const parent = addEntity(scene, 'basic3d:node')
    const child = addEntity(parent.scene, 'basic3d:node', parent.id)
    expect(() => moveEntity(child.scene, 'root', 'root')).toThrow(
      'The scene root cannot be moved.',
    )
    expect(() => moveEntity(child.scene, parent.id, parent.id)).toThrow(
      'An entity cannot be its own parent.',
    )
    expect(() => moveEntity(child.scene, parent.id, child.id)).toThrow(
      'The parent would be inside the entity subtree.',
    )
    expect(() => moveEntity(child.scene, parent.id, 'root', { beforeId: child.id })).toThrow(
      `Anchor "${child.id}" is not a child of "root".`,
    )
    expect(() => moveEntity(child.scene, parent.id, 'root', { beforeId: parent.id })).toThrow(
      'An entity cannot be moved relative to itself.',
    )
  })

  it('resolves effective properties from defaults and overrides', () => {
    const train = trainScene()
    const root = train.entities[0]
    const props = entityProperties(train, root, context())
    expect(props.find((prop) => prop.name === 'speed')?.value).toBe(0)
    const changed = setEntityProp(train, 'root', 'speed', 12)
    expect(entityProperties(changed, changed.entities[0], context())[0].value).toBe(12)
  })

  it('adds field promotions', () => {
    const scene = createEmptyScene()
    scene.entities.push({ id: 'engine', type: 'game:engine', parent: 'root' })
    const promoted = addPromotion(scene, 'power', { entity: 'engine', field: 'power' })
    expect(promoted.promotes?.power).toEqual({ entity: 'engine', field: 'power' })
  })
})

describe('transform composition and expansion', () => {
  it('composes parent and child transforms', () => {
    const parent = normalizeTransform({
      position: [3, 0, 0],
      rotation: [0, 90, 0],
      scale: [1, 1, 1],
    })
    const child = normalizeTransform({ position: [1, 0, 0] })
    const world = composeTransforms(parent, child)
    expect(world.position[0]).toBeCloseTo(3, 6)
    expect(world.position[2]).toBeCloseTo(-1, 6)
    expect(world.rotation[1]).toBeCloseTo(90, 6)
  })

  it('expands a scene instance into concrete entities and slot attachments', () => {
    const train = trainScene()
    const level = levelScene()
    const ctx = context({ '/scenes/train.scene.json': train })
    const expanded = expandScene(level, ctx, '/levels/level01.scene.json')
    expect(expanded.issues).toEqual([])
    const byId = new Map(expanded.entities.map((entity) => [entity.id, entity]))
    const root = byId.get('train_1::root')
    const engine = byId.get('train_1::engine')
    const button = byId.get('button_1')
    expect(root?.type).toBe('game:train')
    expect(root?.parent).toBe('root')
    expect(root?.transform.position).toEqual([3, 1, 0])
    expect(engine?.parent).toBe('train_1::root')
    expect(engine?.props.power).toBe(2)
    expect(button?.parent).toBe('train_1::button_anchor')
    expect(expanded.entities.every((entity) => !entity.id.startsWith('scene_'))).toBe(true)
    expect(expanded.entities.every((entity) => entity.type.includes(':'))).toBe(true)
  })

  it('resolves promoted overrides through nested scene instances', () => {
    const train = trainScene()
    const level = levelScene()
    const ctx = context({ '/scenes/train.scene.json': train })
    level.entities[1].transform = { position: [0, 0, 0] }
    level.entities[1].props = { power: 7 }
    const expanded = expandScene(level, ctx, '/levels/level01.scene.json')
    expect(expanded.entities.find((entity) => entity.id === 'train_1::engine')?.props.power).toBe(7)
  })

  it('resolves effective types', () => {
    const surface = effectiveForType('game:engine', context())
    expect(surface.fields.map((field) => field.name)).toEqual(['power'])
  })
})
