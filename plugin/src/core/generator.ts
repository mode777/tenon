import { isRecord, type ValidationIssue } from './schema'

export type GeneratorScalar = string | number | boolean
export type BinarySource = ArrayBuffer | ArrayBufferView

export interface GeneratorParameterDescriptor {
  key: string
  type: string
  default?: unknown
  title?: string
  description?: string
  enum?: unknown[]
  minimum?: number
  maximum?: number
  multipleOf?: number
  format?: string
  control?: string
  unit?: string
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export interface GeneratorDescriptor {
  format?: string
  formatVersion?: number
  entry?: string
  abi?: {
    input?: { kind?: string; [key: string]: unknown }
    output?: { kind?: string; [key: string]: unknown }
    [key: string]: unknown
  }
  runtime?: { name?: string; version?: string; [key: string]: unknown }
  url?: string
  source?: string
  sha256?: string
  imports?: Record<string, string>
  license?: Record<string, unknown>
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export interface GeneratorParameters {
  schema: GeneratorParameterDescriptor[]
  values: Record<string, GeneratorScalar>
  presets?: Record<string, Record<string, GeneratorScalar>>
  [key: string]: unknown
}

export interface GeneratorPayload {
  version: number
  generator: GeneratorDescriptor
  parameters: GeneratorParameters
  provenance?: Record<string, unknown>
  metadata?: Record<string, unknown>
  [key: string]: unknown
}

export interface ParsedGeneratorNode {
  index: number
  name?: string
  payload: GeneratorPayload
}

export interface ParsedGeneratorAsset {
  path: string
  /** SHA-256 of the GLB bytes, when the loader could hash them. */
  hash?: string
  nodes: ParsedGeneratorNode[]
  issues: ValidationIssue[]
}

export interface GeneratorValueResult {
  values: Record<string, GeneratorScalar>
  issues: ValidationIssue[]
}

const GLB_MAGIC = 0x46546c67
const GLB_VERSION = 2
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942
const MAX_JSON_BYTES = 2 * 1024 * 1024
const MAX_SOURCE_BYTES = 2 * 1024 * 1024
const GENERATOR_EXTENSION = 'TENON_generator'
const PARAMETER_TYPES = new Set(['number', 'integer', 'boolean', 'string'])
const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/
const HTTPS_PATTERN = /^https:\/\//i

function issue(
  path: string,
  code: string,
  message: string,
  severity: ValidationIssue['severity'] = 'error',
): ValidationIssue {
  return { severity, code, message, sourcePath: path }
}

function bytesOf(input: BinarySource): Uint8Array | null {
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  }
  return null
}

function parseJsonChunk(bytes: Uint8Array, path: string): {
  json: Record<string, unknown> | null
  issues: ValidationIssue[]
} {
  const issues: ValidationIssue[] = []
  if (bytes.byteLength < 12) {
    issues.push(issue(path, 'generator-glb', 'The file is too small to be a GLB.'))
    return { json: null, issues }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = view.getUint32(0, true)
  const version = view.getUint32(4, true)
  const declared = view.getUint32(8, true)
  if (magic !== GLB_MAGIC) {
    issues.push(issue(path, 'generator-glb', 'The file is not a binary glTF (GLB) container.'))
    return { json: null, issues }
  }
  if (version !== GLB_VERSION) {
    issues.push(issue(path, 'generator-glb', `Unsupported GLB version ${version}; expected 2.`))
    return { json: null, issues }
  }
  if (declared < 20 || declared > bytes.byteLength) {
    issues.push(issue(path, 'generator-glb', 'The GLB header length does not match the file.'))
    return { json: null, issues }
  }

  let json: Record<string, unknown> | null = null
  let offset = 12
  while (offset + 8 <= declared) {
    const length = view.getUint32(offset, true)
    const type = view.getUint32(offset + 4, true)
    const start = offset + 8
    const end = start + length
    if (end > declared || end > bytes.byteLength) {
      issues.push(issue(path, 'generator-glb', 'A GLB chunk exceeds the container length.'))
      break
    }
    if (type === JSON_CHUNK && json === null) {
      if (length > MAX_JSON_BYTES) {
        issues.push(
          issue(path, 'generator-glb', `The GLB JSON chunk exceeds ${MAX_JSON_BYTES} bytes.`),
        )
      } else {
        try {
          const text = new TextDecoder()
            .decode(bytes.subarray(start, end))
            .replace(/\u0000+$/g, '')
            .trimEnd()
          const parsed: unknown = JSON.parse(text)
          if (!isRecord(parsed)) {
            issues.push(issue(path, 'generator-glb', 'The GLB JSON chunk is not an object.'))
          } else {
            json = parsed
          }
        } catch {
          issues.push(issue(path, 'generator-glb', 'The GLB JSON chunk is not valid JSON.'))
        }
      }
    } else if (type === BIN_CHUNK) {
      // The binary chunk is not read by this parser; the renderer loads the asset.
    }
    offset = end
  }

  if (!isRecord(json)) {
    if (issues.length === 0) {
      issues.push(issue(path, 'generator-glb', 'The GLB has no JSON chunk.'))
    }
    return { json: null, issues }
  }
  const asset = json.asset
  if (!isRecord(asset) || asset.version !== '2.0') {
    issues.push(issue(path, 'generator-glb', 'The GLB does not declare glTF 2.0.'))
    return { json: null, issues }
  }
  return { json, issues }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function valueTypeIssue(value: unknown, key: string): string | null {
  if (typeof value === 'string' || typeof value === 'boolean') return null
  if (typeof value === 'number' && Number.isFinite(value)) return null
  return `Parameter "${key}" must be a string, finite number, or boolean.`
}

function scalarIssue(value: unknown, descriptor: GeneratorParameterDescriptor): string | null {
  const key = descriptor.key
  const type = descriptor.type
  if (type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return `Parameter "${key}" must be a finite number.`
    }
  } else if (type === 'integer') {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      return `Parameter "${key}" must be an integer.`
    }
  } else if (type === 'boolean') {
    if (typeof value !== 'boolean') return `Parameter "${key}" must be true or false.`
  } else if (type === 'string') {
    if (typeof value !== 'string') return `Parameter "${key}" must be a string.`
  } else {
    return `Parameter "${key}" has unsupported type "${type}".`
  }

  if (Array.isArray(descriptor.enum) && !descriptor.enum.some((item) => Object.is(item, value))) {
    return `Parameter "${key}" must be one of its enum values.`
  }
  if (typeof value === 'number') {
    if (descriptor.minimum !== undefined && value < descriptor.minimum) {
      return `Parameter "${key}" must be at least ${descriptor.minimum}.`
    }
    if (descriptor.maximum !== undefined && value > descriptor.maximum) {
      return `Parameter "${key}" must be at most ${descriptor.maximum}.`
    }
    if (descriptor.multipleOf !== undefined) {
      const ratio = value / descriptor.multipleOf
      if (Math.abs(ratio - Math.round(ratio)) > 1e-9) {
        return `Parameter "${key}" must be a multiple of ${descriptor.multipleOf}.`
      }
    }
  }
  if (descriptor.format === 'color' && (typeof value !== 'string' || !COLOR_PATTERN.test(value))) {
    return `Parameter "${key}" must be a #rrggbb colour.`
  }
  return null
}

function descriptorFrom(
  raw: unknown,
  index: number,
  path: string,
  nodeIndex: number,
  issues: ValidationIssue[],
): GeneratorParameterDescriptor | null {
  if (!isRecord(raw)) {
    issues.push(
      issue(path, 'generator-parameter', `Node ${nodeIndex}: parameter ${index} must be an object.`),
    )
    return null
  }
  const key = raw.key
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    issues.push(
      issue(
        path,
        'generator-parameter',
        `Node ${nodeIndex}: parameter ${index} needs a valid "key".`,
      ),
    )
    return null
  }
  if (typeof raw.type !== 'string' || !PARAMETER_TYPES.has(raw.type)) {
    issues.push(
      issue(
        path,
        'generator-parameter',
        `Node ${nodeIndex}: parameter "${key}" has an unsupported type.`,
      ),
    )
    return null
  }
  const descriptor = { ...raw, key, type: raw.type } as GeneratorParameterDescriptor
  if (raw.default !== undefined) {
    const message = scalarIssue(raw.default, descriptor)
    if (message) {
      issues.push(
        issue(path, 'generator-parameter', `Node ${nodeIndex}: default ${message}`),
      )
    }
  }
  if (raw.enum !== undefined) {
    if (!Array.isArray(raw.enum) || raw.enum.length === 0) {
      issues.push(
        issue(path, 'generator-parameter', `Node ${nodeIndex}: parameter "${key}" needs a non-empty enum.`),
      )
    } else {
      const seen = new Set<string>()
      for (const item of raw.enum) {
        const message = scalarIssue(item, descriptor)
        if (message) {
          issues.push(issue(path, 'generator-parameter', `Node ${nodeIndex}: enum ${message}`))
        }
        const token = `${typeof item}:${String(item)}`
        if (seen.has(token)) {
          issues.push(
            issue(path, 'generator-parameter', `Node ${nodeIndex}: parameter "${key}" has duplicate enum values.`),
          )
        }
        seen.add(token)
      }
    }
  }
  if (raw.minimum !== undefined && (typeof raw.minimum !== 'number' || !Number.isFinite(raw.minimum))) {
    issues.push(issue(path, 'generator-parameter', `Node ${nodeIndex}: "${key}" minimum must be a number.`))
  }
  if (raw.maximum !== undefined && (typeof raw.maximum !== 'number' || !Number.isFinite(raw.maximum))) {
    issues.push(issue(path, 'generator-parameter', `Node ${nodeIndex}: "${key}" maximum must be a number.`))
  }
  if (
    typeof raw.minimum === 'number' &&
    typeof raw.maximum === 'number' &&
    raw.minimum > raw.maximum
  ) {
    issues.push(issue(path, 'generator-parameter', `Node ${nodeIndex}: "${key}" minimum exceeds maximum.`))
  }
  if (
    raw.multipleOf !== undefined &&
    (typeof raw.multipleOf !== 'number' || !Number.isFinite(raw.multipleOf) || raw.multipleOf <= 0)
  ) {
    issues.push(
      issue(path, 'generator-parameter', `Node ${nodeIndex}: "${key}" multipleOf must be greater than zero.`),
    )
  }
  if (raw.format !== undefined && raw.format !== 'color') {
    issues.push(
      issue(
        path,
        'generator-parameter',
        `Node ${nodeIndex}: "${key}" uses an unknown format; it is ignored.`,
        'warning',
      ),
    )
  }
  return descriptor
}

function parseValues(
  raw: unknown,
  descriptors: GeneratorParameterDescriptor[],
  path: string,
  nodeIndex: number,
  label: string,
  issues: ValidationIssue[],
): Record<string, GeneratorScalar> {
  const values: Record<string, GeneratorScalar> = {}
  if (raw === undefined) return values
  if (!isRecord(raw)) {
    issues.push(issue(path, 'generator-value', `Node ${nodeIndex}: ${label} must be an object.`))
    return values
  }
  const byKey = new Map(descriptors.map((descriptor) => [descriptor.key, descriptor]))
  for (const [key, value] of Object.entries(raw)) {
    const descriptor = byKey.get(key)
    if (!descriptor) {
      issues.push(
        issue(path, 'generator-value', `Node ${nodeIndex}: ${label} has unknown parameter "${key}".`),
      )
      continue
    }
    const typeMessage = valueTypeIssue(value, key)
    if (typeMessage) {
      issues.push(issue(path, 'generator-value', `Node ${nodeIndex}: ${typeMessage}`))
      continue
    }
    const message = scalarIssue(value, descriptor)
    if (message) {
      issues.push(issue(path, 'generator-value', `Node ${nodeIndex}: ${message}`))
      continue
    }
    values[key] = value as GeneratorScalar
  }
  return values
}

export function parseGeneratorPayload(
  raw: unknown,
  path: string,
  nodeIndex: number,
): { payload?: GeneratorPayload; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = []
  const fail = (code: string, message: string): { issues: ValidationIssue[] } => {
    issues.push(issue(path, code, `Node ${nodeIndex}: ${message}`))
    return { issues }
  }
  if (!isRecord(raw)) return fail('generator-payload', 'payload must be an object.')
  if (raw.version !== 1) {
    return fail('generator-payload-version', `unsupported payload version ${String(raw.version)}.`)
  }
  if (!isRecord(raw.generator)) return fail('generator-payload', 'generator must be an object.')
  if (!isRecord(raw.parameters)) return fail('generator-payload', 'parameters must be an object.')
  if (!Array.isArray(raw.parameters.schema)) {
    return fail('generator-payload', 'parameters.schema must be an array.')
  }
  if (!isRecord(raw.parameters.values)) {
    return fail('generator-payload', 'parameters.values must be an object.')
  }

  const descriptors: GeneratorParameterDescriptor[] = []
  const keys = new Set<string>()
  raw.parameters.schema.forEach((entry, index) => {
    const descriptor = descriptorFrom(entry, index, path, nodeIndex, issues)
    if (!descriptor) return
    if (keys.has(descriptor.key)) {
      issues.push(
        issue(path, 'generator-parameter', `Node ${nodeIndex}: parameter "${descriptor.key}" is duplicated.`),
      )
      return
    }
    keys.add(descriptor.key)
    descriptors.push(descriptor)
  })

  const generator = raw.generator as GeneratorDescriptor
  if (typeof generator.format !== 'string' || generator.format !== 'javascript-esm') {
    issues.push(
      issue(
        path,
        'generator-format',
        `Node ${nodeIndex}: unsupported generator format "${String(generator.format)}"; parameters are readable but the generator cannot run.`,
        'warning',
      ),
    )
  }
  if (generator.formatVersion !== 1) {
    issues.push(
      issue(
        path,
        'generator-format',
        `Node ${nodeIndex}: unsupported generator format version "${String(generator.formatVersion)}".`,
        'warning',
      ),
    )
  }
  if (typeof generator.entry !== 'string' || generator.entry.length === 0) {
    issues.push(issue(path, 'generator-payload', `Node ${nodeIndex}: generator.entry is required.`))
  }
  if (!isRecord(generator.abi) || !isRecord(generator.abi.input) || !isRecord(generator.abi.output)) {
    issues.push(
      issue(path, 'generator-abi', `Node ${nodeIndex}: generator.abi must declare input and output.`, 'warning'),
    )
  } else {
    if (generator.abi.input.kind !== 'parameter-object') {
      issues.push(
        issue(path, 'generator-abi', `Node ${nodeIndex}: unsupported input ABI "${String(generator.abi.input.kind)}".`, 'warning'),
      )
    }
    if (generator.abi.output.kind !== 'object3d') {
      issues.push(
        issue(path, 'generator-abi', `Node ${nodeIndex}: unsupported output ABI "${String(generator.abi.output.kind)}".`, 'warning'),
      )
    }
  }
  if (!isRecord(generator.runtime) || generator.runtime.name !== 'three' || typeof generator.runtime.version !== 'string') {
    issues.push(
      issue(
        path,
        'generator-runtime',
        `Node ${nodeIndex}: generator.runtime must name a three.js version.`,
        'warning',
      ),
    )
  }
  const source = typeof generator.source === 'string' ? generator.source : undefined
  const url = typeof generator.url === 'string' ? generator.url : undefined
  if (source === undefined && url === undefined) {
    issues.push(issue(path, 'generator-source', `Node ${nodeIndex}: generator needs a source or url.`))
  }
  if (url !== undefined && !HTTPS_PATTERN.test(url)) {
    issues.push(issue(path, 'generator-source', `Node ${nodeIndex}: generator.url must use HTTPS.`))
  }
  if (source !== undefined && new TextEncoder().encode(source).byteLength > MAX_SOURCE_BYTES) {
    issues.push(issue(path, 'generator-source', `Node ${nodeIndex}: generator.source exceeds ${MAX_SOURCE_BYTES} bytes.`))
  }
  if (typeof generator.sha256 !== 'string' || !SHA256_PATTERN.test(generator.sha256)) {
    issues.push(
      issue(path, 'generator-source', `Node ${nodeIndex}: generator.sha256 must be 64 lowercase hex characters.`),
    )
  }
  if (generator.imports === undefined) {
    issues.push(
      issue(
        path,
        'generator-imports',
        `Node ${nodeIndex}: generator.imports has no "three" mapping; the CDN host cannot resolve three.`,
        'warning',
      ),
    )
  } else if (!isRecord(generator.imports)) {
    issues.push(issue(path, 'generator-imports', `Node ${nodeIndex}: generator.imports must be an object.`))
  } else {
    for (const [specifier, target] of Object.entries(generator.imports)) {
      if (typeof target !== 'string' || !HTTPS_PATTERN.test(target)) {
        issues.push(
          issue(path, 'generator-imports', `Node ${nodeIndex}: import "${specifier}" must be an HTTPS URL.`),
        )
      }
    }
    if (typeof generator.imports.three !== 'string' || generator.imports.three.length === 0) {
      issues.push(
        issue(
          path,
          'generator-imports',
          `Node ${nodeIndex}: generator.imports has no "three" mapping; the CDN host cannot resolve three.`,
          'warning',
        ),
      )
    }
  }

  const values = parseValues(raw.parameters.values, descriptors, path, nodeIndex, 'parameters.values', issues)
  let presets: Record<string, Record<string, GeneratorScalar>> | undefined
  if (raw.parameters.presets !== undefined) {
    if (!isRecord(raw.parameters.presets)) {
      issues.push(issue(path, 'generator-value', `Node ${nodeIndex}: parameters.presets must be an object.`))
    } else {
      presets = {}
      for (const [name, preset] of Object.entries(raw.parameters.presets)) {
        presets[name] = parseValues(preset, descriptors, path, nodeIndex, `preset "${name}"`, issues)
      }
    }
  }

  return {
    payload: {
      ...raw,
      version: 1,
      generator,
      parameters: {
        ...raw.parameters,
        schema: descriptors,
        values,
        ...(presets === undefined ? {} : { presets }),
      },
    },
    issues,
  }
}

export function parseGeneratorGlb(input: BinarySource, path: string): ParsedGeneratorAsset {
  const issues: ValidationIssue[] = []
  const container = parseJsonChunk(bytesOf(input) ?? new Uint8Array(), path)
  issues.push(...container.issues)
  if (!container.json) return { path, nodes: [], issues }

  const json = container.json
  const used = stringArray(json.extensionsUsed)
  const required = stringArray(json.extensionsRequired)
  const declared = used.includes(GENERATOR_EXTENSION) || required.includes(GENERATOR_EXTENSION)
  const nodesWithExtension = Array.isArray(json.nodes)
    ? json.nodes.some(
        (rawNode) =>
          isRecord(rawNode) &&
          isRecord(rawNode.extensions) &&
          GENERATOR_EXTENSION in rawNode.extensions,
      )
    : false
  if (required.includes(GENERATOR_EXTENSION)) {
    issues.push(
      issue(path, 'generator-extension', `${GENERATOR_EXTENSION} must not be listed in extensionsRequired.`),
    )
  }
  if (!declared && !nodesWithExtension) return { path, nodes: [], issues }
  if (nodesWithExtension && !used.includes(GENERATOR_EXTENSION)) {
    issues.push(
      issue(path, 'generator-extension', `${GENERATOR_EXTENSION} is used on a node but missing from extensionsUsed.`),
    )
  }

  const nodes: ParsedGeneratorNode[] = []
  if (!Array.isArray(json.nodes)) {
    issues.push(issue(path, 'generator-glb', 'The GLB has no nodes array.'))
    return { path, nodes, issues }
  }

  json.nodes.forEach((rawNode, index) => {
    if (!isRecord(rawNode)) return
    const extensions = rawNode.extensions
    if (!isRecord(extensions) || !(GENERATOR_EXTENSION in extensions)) return
    const parsed = parseGeneratorPayload(extensions[GENERATOR_EXTENSION], path, index)
    issues.push(...parsed.issues)
    if (parsed.payload) {
      nodes.push({
        index,
        ...(typeof rawNode.name === 'string' ? { name: rawNode.name } : {}),
        payload: parsed.payload,
      })
    }
    const children = rawNode.children
    if (!Array.isArray(children) || children.length === 0) {
      issues.push(
        issue(
          path,
          'generator-baked-missing',
          `Node ${index}: the generator node has no baked child subtree.`,
          'warning',
        ),
      )
    }
  })

  const names = new Map<string, number>()
  for (const node of nodes) {
    if (!node.name) continue
    if (names.has(node.name)) {
      issues.push(
        issue(path, 'generator-node-name', `Generator node name "${node.name}" is duplicated.`),
      )
    }
    names.set(node.name, node.index)
  }

  return { path, nodes, issues }
}

export function validateGeneratorValues(
  payload: GeneratorPayload,
  overrides?: Record<string, unknown>,
  options: { requireComplete?: boolean } = {},
): GeneratorValueResult {
  const issues: ValidationIssue[] = []
  const descriptors = payload.parameters.schema
  const byKey = new Map(descriptors.map((descriptor) => [descriptor.key, descriptor]))
  const values: Record<string, GeneratorScalar> = {}

  for (const descriptor of descriptors) {
    if (descriptor.default !== undefined) {
      const message = scalarIssue(descriptor.default, descriptor)
      if (message) {
        issues.push(
          issue('', 'generator-value', `Default ${message}`),
        )
      } else {
        values[descriptor.key] = descriptor.default as GeneratorScalar
      }
    }
  }

  const merge = (raw: Record<string, unknown>, label: string, strictComplete: boolean) => {
    for (const [key, value] of Object.entries(raw)) {
      const descriptor = byKey.get(key)
      if (!descriptor) {
        issues.push(issue('', 'generator-value', `${label} has unknown parameter "${key}".`))
        continue
      }
      const message = valueTypeIssue(value, key) ?? scalarIssue(value, descriptor)
      if (message) {
        issues.push(issue('', 'generator-value', `${label}: ${message}`))
        continue
      }
      values[key] = value as GeneratorScalar
    }
    if (strictComplete) {
      for (const descriptor of descriptors) {
        if (!(descriptor.key in raw)) {
          issues.push(
            issue('', 'generator-value', `${label} is missing parameter "${descriptor.key}".`),
          )
        }
      }
    }
  }

  merge(payload.parameters.values, 'parameters.values', false)
  if (overrides !== undefined) merge(overrides, 'scene values', options.requireComplete === true)

  for (const descriptor of descriptors) {
    if (!(descriptor.key in values)) {
      issues.push(
        issue('', 'generator-value', `Parameter "${descriptor.key}" has no value or default.`),
      )
    } else {
      const message = scalarIssue(values[descriptor.key], descriptor)
      if (message) issues.push(issue('', 'generator-value', message))
    }
  }

  return { values, issues }
}

/**
 * Merge a named preset over the current values. Presets are partial maps: keys they do not
 * mention keep their current value. Invalid preset entries are reported and skipped.
 */
export function applyGeneratorPreset(
  payload: GeneratorPayload,
  values: Record<string, GeneratorScalar>,
  presetName: string,
): GeneratorValueResult & { applied: boolean } {
  const preset = payload.parameters.presets?.[presetName]
  if (preset === undefined) return { values, issues: [], applied: false }
  const byKey = new Map(payload.parameters.schema.map((descriptor) => [descriptor.key, descriptor]))
  const issues: ValidationIssue[] = []
  const next = { ...values }
  for (const [key, value] of Object.entries(preset)) {
    const descriptor = byKey.get(key)
    if (!descriptor) {
      issues.push(
        issue('', 'generator-value', `Preset "${presetName}" has unknown parameter "${key}".`),
      )
      continue
    }
    const message = valueTypeIssue(value, key) ?? scalarIssue(value, descriptor)
    if (message) {
      issues.push(issue('', 'generator-value', `Preset "${presetName}": ${message}`))
      continue
    }
    next[key] = value as GeneratorScalar
  }
  return { values: next, issues, applied: true }
}

export function sortedGeneratorImports(
  imports: Record<string, string> | undefined,
): Array<[string, string]> {
  return Object.entries(imports ?? {}).sort(([left], [right]) => left.localeCompare(right))
}

export function findGeneratorNode(
  asset: ParsedGeneratorAsset,
  index: number,
  name?: string,
): ParsedGeneratorNode | undefined {
  if (name !== undefined) return asset.nodes.find((node) => node.name === name)
  return asset.nodes.find((node) => node.index === index)
}

export function shortGeneratorValueKey(values: Record<string, unknown>): string {
  return JSON.stringify(
    Object.entries(values).sort(([left], [right]) => left.localeCompare(right)),
  )
}
