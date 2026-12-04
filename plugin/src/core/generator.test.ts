import { describe, expect, it } from 'vitest'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  applyGeneratorPreset,
  findGeneratorNode,
  parseGeneratorGlb,
  validateGeneratorValues,
  type GeneratorPayload,
} from './generator'
import { makeGeneratorGlb, sampleGeneratorPayload } from './generator.fixtures'

function assetFor(payload: GeneratorPayload, name = 'ring') {
  return parseGeneratorGlb(makeGeneratorGlb([{ payload, name }]), '/assets/ring.glb')
}

describe('parseGeneratorGlb', () => {
  it('parses a generator node and its parameter schema', () => {
    const asset = assetFor(sampleGeneratorPayload())
    expect(asset.issues).toEqual([])
    expect(asset.nodes).toHaveLength(1)
    expect(asset.nodes[0]?.index).toBe(0)
    expect(asset.nodes[0]?.name).toBe('ring')
    expect(asset.nodes[0]?.payload.version).toBe(1)
    expect(asset.nodes[0]?.payload.generator.entry).toBe('entry')
    expect(asset.nodes[0]?.payload.parameters.schema).toHaveLength(6)
    expect(asset.nodes[0]?.payload.parameters.values.radius).toBe(6)
    expect(asset.nodes[0]?.payload.parameters.presets?.b).toEqual({
      style: 'b',
      radius: 8,
      tint: '#112233',
    })
  })

  it('parses multiple generator nodes and matches by name or index', () => {
    const first = sampleGeneratorPayload()
    const second = sampleGeneratorPayload()
    second.parameters.values.radius = 2
    const asset = parseGeneratorGlb(
      makeGeneratorGlb([
        { payload: first, name: 'floorRing' },
        { payload: second, name: 'roof' },
      ]),
      '/assets/multi.glb',
    )
    expect(asset.issues).toEqual([])
    expect(asset.nodes.map((node) => node.name)).toEqual(['floorRing', 'roof'])
    expect(findGeneratorNode(asset, 0, 'roof')?.index).toBe(2)
    expect(findGeneratorNode(asset, 0)?.name).toBe('floorRing')
  })

  it('returns no generator nodes for a plain GLB', () => {
    const asset = parseGeneratorGlb(makeGeneratorGlb([]), '/assets/plain.glb')
    expect(asset.nodes).toEqual([])
    expect(asset.issues).toEqual([])
  })

  it('reports malformed GLB containers', () => {
    expect(parseGeneratorGlb(new Uint8Array([1, 2, 3]), '/assets/bad.glb').issues[0]?.code).toBe(
      'generator-glb',
    )
    const truncated = makeGeneratorGlb([{ payload: sampleGeneratorPayload() }]).slice(0, 20)
    expect(parseGeneratorGlb(truncated, '/assets/truncated.glb').issues[0]?.code).toBe(
      'generator-glb',
    )
    const noJson = new Uint8Array(makeGeneratorGlb([{ payload: sampleGeneratorPayload() }]))
    new DataView(noJson.buffer).setUint32(16, 0x004e4942, true)
    expect(parseGeneratorGlb(noJson, '/assets/no-json.glb').issues.some((item) => item.code === 'generator-glb')).toBe(true)
  })

  it('reports extension declaration errors', () => {
    const missingUsed = parseGeneratorGlb(
      makeGeneratorGlb([{ payload: sampleGeneratorPayload() }], { extensionsUsed: false }),
      '/assets/missing-used.glb',
    )
    expect(missingUsed.issues.some((item) => item.code === 'generator-extension')).toBe(true)

    const required = parseGeneratorGlb(
      makeGeneratorGlb([{ payload: sampleGeneratorPayload() }], { extensionsRequired: true }),
      '/assets/required.glb',
    )
    expect(required.issues.some((item) => item.code === 'generator-extension')).toBe(true)
  })

  it('reports payload and parameter errors', () => {
    const wrongVersion = sampleGeneratorPayload()
    wrongVersion.version = 2
    expect(assetFor(wrongVersion).issues.some((item) => item.code === 'generator-payload-version')).toBe(true)

    const badHash = sampleGeneratorPayload()
    badHash.generator.sha256 = 'abc'
    expect(assetFor(badHash).issues.some((item) => item.code === 'generator-source')).toBe(true)

    const badDefault = sampleGeneratorPayload()
    badDefault.parameters.schema[0]!.default = 20
    expect(assetFor(badDefault).issues.some((item) => item.code === 'generator-parameter')).toBe(true)

    const unsupportedType = sampleGeneratorPayload()
    unsupportedType.parameters.schema[0]!.type = 'vec3'
    expect(assetFor(unsupportedType).issues.some((item) => item.code === 'generator-parameter')).toBe(true)

    const duplicateKey = sampleGeneratorPayload()
    duplicateKey.parameters.schema[1]!.key = 'radius'
    expect(assetFor(duplicateKey).issues.some((item) => item.code === 'generator-parameter')).toBe(true)

    const badPreset = sampleGeneratorPayload()
    badPreset.parameters.presets = { a: { radius: 99 } }
    const presetIssues = assetFor(badPreset).issues
    expect(
      presetIssues.some(
        (item) => item.code === 'generator-value' && item.message.includes('radius'),
      ),
    ).toBe(true)
  })

  it('warns when the generator has no three import mapping', () => {
    const payload = sampleGeneratorPayload()
    delete payload.generator.imports
    const asset = assetFor(payload)
    expect(
      asset.issues.some(
        (item) => item.code === 'generator-imports' && item.severity === 'warning',
      ),
    ).toBe(true)
  })

  it('warns when a generator node has no baked subtree', () => {
    const asset = parseGeneratorGlb(
      makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'ring', children: false }]),
      '/assets/unbaked.glb',
    )
    expect(asset.issues.some((item) => item.code === 'generator-baked-missing' && item.severity === 'warning')).toBe(true)
  })

  it('reports duplicate generator-node names', () => {
    const asset = parseGeneratorGlb(
      makeGeneratorGlb([
        { payload: sampleGeneratorPayload(), name: 'ring' },
        { payload: sampleGeneratorPayload(), name: 'ring' },
      ]),
      '/assets/duplicate.glb',
    )
    expect(asset.issues.some((item) => item.code === 'generator-node-name')).toBe(true)
  })
})

describe('validateGeneratorValues', () => {
  it('merges defaults, payload values, and scene overrides', () => {
    const payload = sampleGeneratorPayload()
    const result = validateGeneratorValues(
      payload,
      { radius: 8, segments: 128, enabled: false, label: 'wide', tint: '#112233', style: 'b' },
      { requireComplete: true },
    )
    expect(result.issues).toEqual([])
    expect(result.values).toMatchObject({
      radius: 8,
      segments: 128,
      enabled: false,
      label: 'wide',
      tint: '#112233',
      style: 'b',
    })
  })

  it('reports missing, unknown, and out-of-range scene values', () => {
    const payload = sampleGeneratorPayload()
    const result = validateGeneratorValues(
      payload,
      { radius: 99, segments: 128, enabled: false, label: 'wide', tint: '#112233', style: 'b', extra: 1 },
      { requireComplete: true },
    )
    expect(result.issues.some((item) => item.code === 'generator-value' && item.message.includes('radius'))).toBe(true)
    expect(result.issues.some((item) => item.code === 'generator-value' && item.message.includes('extra'))).toBe(true)

    const missing = validateGeneratorValues(
      payload,
      { radius: 8, segments: 128, enabled: false, label: 'wide', tint: '#112233' },
      { requireComplete: true },
    )
    expect(missing.issues.some((item) => item.code === 'generator-value' && item.message.includes('style'))).toBe(true)
  })
})

describe('applyGeneratorPreset', () => {
  it('applies a partial preset without changing unmentioned keys', () => {
    const payload = sampleGeneratorPayload()
    const current = { ...payload.parameters.values, radius: 3, label: 'custom' }
    const result = applyGeneratorPreset(payload, current, 'b')
    expect(result.applied).toBe(true)
    expect(result.issues).toEqual([])
    expect(result.values).toMatchObject({
      style: 'b',
      radius: 8,
      tint: '#112233',
      segments: 96,
      enabled: true,
      label: 'custom',
    })
  })

  it('returns the current values when the preset does not exist', () => {
    const payload = sampleGeneratorPayload()
    const current = { ...payload.parameters.values }
    const result = applyGeneratorPreset(payload, current, 'missing')
    expect(result.applied).toBe(false)
    expect(result.values).toBe(current)
    expect(result.issues).toEqual([])
  })

  it('rejects invalid preset entries and keeps the current values', () => {
    const payload = sampleGeneratorPayload()
    payload.parameters.presets = {
      bad: { radius: 99, tint: 'not-a-colour', style: 'z', unknown: 1, segments: 120 },
    }
    const current = { ...payload.parameters.values }
    const result = applyGeneratorPreset(payload, current, 'bad')
    expect(result.applied).toBe(true)
    expect(result.values).toEqual({ ...current, segments: 120 })
    expect(result.issues).toHaveLength(4)
    expect(result.issues.map((item) => item.message).join('\n')).toMatch(
      /radius|colour|enum|unknown parameter/,
    )
  })
})

describe('baked fallback', () => {
  it('loads the baked subtree through GLTFLoader despite the extension', async () => {
    const glb = makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'ring' }])
    const loader = new GLTFLoader()
    const gltf = await new Promise<Awaited<ReturnType<GLTFLoader['parseAsync']>>>(
      (resolve, reject) => loader.parse(glb, '', resolve, reject),
    )
    expect(gltf.scene.getObjectByName('ring-baked')).toBeTruthy()
  })
})
