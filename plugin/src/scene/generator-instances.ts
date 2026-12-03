import type { ValidationIssue } from '../core/schema'
import {
  findGeneratorNode,
  validateGeneratorValues,
  type GeneratorScalar,
  type ParsedGeneratorAsset,
  type ParsedGeneratorNode,
} from '../core/generator'
import {
  effectiveForType,
  normalizeScenePath,
  resolveScenePath,
  sceneWorkspacePath,
  type SceneDocument,
  type SceneEntity,
  type SceneGeneratorNode,
  type SceneValidationContext,
} from '../core/scene'

export interface ResolvedGeneratorNode {
  /** Stable UI/runtime key within the open scene. */
  key: string
  entityId: string
  field: string
  scenePath: string
  assetPath: string
  asset: ParsedGeneratorAsset
  node: ParsedGeneratorNode
  entry?: SceneGeneratorNode
  values: Record<string, GeneratorScalar>
  issues: ValidationIssue[]
}

function findEntry(
  entries: SceneGeneratorNode[] | undefined,
  assetNode: ParsedGeneratorNode,
): SceneGeneratorNode | undefined {
  if (!entries) return undefined
  if (assetNode.name) {
    const named = entries.find((entry) => entry.name === assetNode.name)
    if (named) return named
  }
  return entries.find((entry) => entry.node === assetNode.index)
}

export function resolveEntityGeneratorInstances(
  entity: SceneEntity,
  document: SceneDocument,
  context: SceneValidationContext,
): ResolvedGeneratorNode[] {
  if (!entity.type || entity.scene) return []
  const scenePath = sceneWorkspacePath(document, context) ?? ''
  const effective = effectiveForType(entity.type, context)
  if (effective.issues.length > 0) return []
  const assetFields = effective.fields.filter((field) => field.field.type === 'assetRef')
  const resolved: ResolvedGeneratorNode[] = []
  for (const field of assetFields) {
    const value = entity.props?.[field.name]
    if (typeof value !== 'string' || value.length === 0) continue
    const assetPath = normalizeScenePath(resolveScenePath(value, scenePath))
    const asset = context.generatorAssets?.[assetPath]
    if (!asset || asset.nodes.length === 0) continue
    const entries = entity.generators?.[field.name]?.nodes
    for (const node of asset.nodes) {
      const entry = findEntry(entries, node)
      const result = validateGeneratorValues(node.payload, entry?.values, {
        requireComplete: entry !== undefined,
      })
      resolved.push({
        key: `${entity.id}:${field.name}:${node.index}`,
        entityId: entity.id,
        field: field.name,
        scenePath,
        assetPath,
        asset,
        node,
        ...(entry === undefined ? {} : { entry }),
        values: result.values,
        issues: [...asset.issues, ...result.issues],
      })
    }
  }
  return resolved
}

export function resolveSceneGeneratorInstances(
  document: SceneDocument,
  context: SceneValidationContext,
): ResolvedGeneratorNode[] {
  return document.entities.flatMap((entity) =>
    resolveEntityGeneratorInstances(entity, document, context),
  )
}

export function generatorNodeByKey(
  document: SceneDocument,
  context: SceneValidationContext,
  key: string,
): ResolvedGeneratorNode | undefined {
  return resolveSceneGeneratorInstances(document, context).find((node) => node.key === key)
}

export function findResolvedNode(
  nodes: ResolvedGeneratorNode[],
  key: string,
): ResolvedGeneratorNode | undefined {
  return nodes.find((node) => node.key === key)
}

export { findGeneratorNode }
