import { hashGlb } from '@tenon/output-validator'
import {
  normalizeScenePath,
  referenceEscapesWorkspace,
  resolveScenePath,
  type SceneDocument,
} from './scene'
import { parseGeneratorGlb, type ParsedGeneratorAsset } from './generator'

export interface GeneratorAssetReader {
  readFile(path: string, encoding: 'binary'): Promise<{ bytes: ArrayBuffer }>
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Workspace paths of `.glb` files referenced by scene props. The scene envelope
 * is keyed by assetRef field, so the asset path is already in the entity's props.
 */
export function generatorAssetPaths(
  scenes: Array<{ path: string; scene?: SceneDocument | null }>,
): string[] {
  const paths = new Set<string>()
  for (const scene of scenes) {
    if (!scene.scene) continue
    for (const entity of scene.scene.entities) {
      for (const value of Object.values(entity.props ?? {})) {
        if (typeof value !== 'string' || !value.toLowerCase().endsWith('.glb')) continue
        if (referenceEscapesWorkspace(value, scene.path)) continue
        const resolved = resolveScenePath(value, scene.path)
        if (resolved) paths.add(normalizeScenePath(resolved))
      }
    }
  }
  return [...paths].sort()
}

export async function loadGeneratorAssets(
  reader: GeneratorAssetReader,
  paths: string[],
): Promise<Record<string, ParsedGeneratorAsset>> {
  const assets: Record<string, ParsedGeneratorAsset> = {}
  for (const rawPath of [...new Set(paths)].sort()) {
    const path = normalizeScenePath(rawPath)
    try {
      const content = await reader.readFile(path, 'binary')
      const parsed = parseGeneratorGlb(content.bytes, path)
      const hash = await hashGlb(content.bytes).catch(() => undefined)
      assets[path] = hash === undefined ? parsed : { ...parsed, hash }
    } catch (error) {
      assets[path] = {
        path,
        nodes: [],
        issues: [
          {
            severity: 'error',
            code: 'generator-asset-read',
            message: `Could not read generator asset "${path}": ${errorMessage(error)}`,
            sourcePath: path,
          },
        ],
      }
    }
  }
  return assets
}
