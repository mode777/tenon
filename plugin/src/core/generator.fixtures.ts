import type { GeneratorPayload } from './generator'

export interface GeneratorFixtureNode {
  payload: GeneratorPayload
  name?: string
  children?: boolean
}

export function sampleGeneratorPayload(): GeneratorPayload {
  return {
    version: 1,
    generator: {
      format: 'javascript-esm',
      formatVersion: 1,
      entry: 'entry',
      abi: {
        input: { kind: 'parameter-object' },
        output: { kind: 'object3d' },
      },
      runtime: { name: 'three', version: '0.180.0' },
      imports: {
        three: 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js',
        'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/',
      },
      source: 'export function entry(values) { return null }',
      sha256: 'a5f1cda02bbe5c7f811731afc5800f11a36636615e74e91b6547578ab5773383',
    },
    parameters: {
      schema: [
        {
          key: 'radius',
          type: 'number',
          default: 4,
          minimum: 0.1,
          maximum: 10,
          title: 'Radius',
        },
        {
          key: 'segments',
          type: 'integer',
          default: 64,
          minimum: 3,
          maximum: 256,
          multipleOf: 1,
        },
        { key: 'enabled', type: 'boolean', default: true },
        { key: 'label', type: 'string', default: 'ring' },
        {
          key: 'tint',
          type: 'string',
          format: 'color',
          default: '#c8b89e',
        },
        {
          key: 'style',
          type: 'string',
          enum: ['a', 'b'],
          default: 'a',
        },
      ],
      values: {
        radius: 6,
        segments: 96,
        enabled: true,
        label: 'ring',
        tint: '#c8b89e',
        style: 'a',
      },
      presets: {
        a: { style: 'a', tint: '#c8b89e' },
        b: { style: 'b', radius: 8, tint: '#112233' },
      },
    },
    provenance: { title: 'Fixture generator' },
  }
}

function triangleBytes(): Uint8Array {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const indices = new Uint16Array([0, 1, 2])
  const bytes = new Uint8Array(positions.byteLength + indices.byteLength)
  bytes.set(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength), 0)
  bytes.set(
    new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
    positions.byteLength,
  )
  return bytes
}

function padded(bytes: Uint8Array, fill: number): Uint8Array {
  const length = Math.ceil(bytes.length / 4) * 4
  const out = new Uint8Array(length)
  out.set(bytes)
  out.fill(fill, bytes.length)
  return out
}

/**
 * Build a minimal valid GLB with a triangle mesh. Each generator node wraps a
 * baked mesh child, matching the wrapper/subtree shape of the extension.
 */
export function makeGeneratorGlb(
  generatorNodes: GeneratorFixtureNode[],
  options: { extensionsUsed?: boolean; extensionsRequired?: boolean } = {},
): ArrayBuffer {
  const binary = triangleBytes()
  const nodes: Record<string, unknown>[] = []
  const roots: number[] = []

  if (generatorNodes.length === 0) {
    nodes.push({ name: 'baked', mesh: 0 })
    roots.push(0)
  } else {
    for (const generator of generatorNodes) {
      const wrapperIndex = nodes.length
      const bakedIndex = wrapperIndex + 1
      const name = generator.name ?? `generator${wrapperIndex}`
      nodes.push({
        name,
        mesh: undefined,
        children: generator.children === false ? undefined : [bakedIndex],
        extensions: { TENON_generator: generator.payload },
      })
      nodes.push({ name: `${name}-baked`, mesh: 0 })
      roots.push(wrapperIndex)
    }
    for (const node of nodes) {
      if (node.mesh === undefined) delete node.mesh
    }
  }

  const json: Record<string, unknown> = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes,
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1 }],
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    buffers: [{ byteLength: binary.byteLength }],
  }
  if (generatorNodes.length > 0 && options.extensionsUsed !== false) {
    json.extensionsUsed = ['TENON_generator']
  }
  if (options.extensionsRequired) {
    json.extensionsRequired = ['TENON_generator']
  }

  const jsonChunk = padded(new TextEncoder().encode(JSON.stringify(json)), 0x20)
  const binChunk = padded(binary, 0)
  const total = 12 + 8 + jsonChunk.byteLength + 8 + binChunk.byteLength
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, jsonChunk.byteLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(jsonChunk, 20)
  const binHeader = 20 + jsonChunk.byteLength
  view.setUint32(binHeader, binChunk.byteLength, true)
  view.setUint32(binHeader + 4, 0x004e4942, true)
  out.set(binChunk, binHeader + 8)
  return out.buffer
}
