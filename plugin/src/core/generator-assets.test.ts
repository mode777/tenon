import { describe, expect, it, vi } from 'vitest'
import { generatorAssetPaths, loadGeneratorAssets } from './generator-assets'
import { makeGeneratorGlb, sampleGeneratorPayload } from './generator.fixtures'
import type { SceneDocument } from './scene'

function scene(mesh = '/assets/ring.glb'): SceneDocument {
  return {
    id: 'scene',
    requires: ['basic3d@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'basic3d:node' },
      { id: 'ring', type: 'basic3d:mesh', parent: 'root', props: { mesh } },
    ],
  }
}

describe('generatorAssetPaths', () => {
  it('collects, resolves, and deduplicates referenced GLBs', () => {
    const paths = generatorAssetPaths([
      { path: '/scenes/train.scene.json', scene: scene('../assets/ring.glb') },
      { path: '/levels/one.scene.json', scene: scene('/assets/ring.glb') },
      { path: '/scenes/other.scene.json', scene: scene('other.glb') },
      { path: '/scenes/not-glb.scene.json', scene: scene('/assets/texture.png') },
    ])
    expect(paths).toEqual(['/assets/ring.glb', '/scenes/other.glb'])
  })

  it('ignores references that escape the workspace', () => {
    const paths = generatorAssetPaths([
      { path: '/scenes/one.scene.json', scene: scene('../../assets/ring.glb') },
    ])
    expect(paths).toEqual([])
  })
})

describe('loadGeneratorAssets', () => {
  it('parses referenced GLBs and reports read failures', async () => {
    const readFile = vi.fn(async (path: string, encoding: string) => {
      if (encoding !== 'binary') throw new Error('unexpected encoding')
      if (path === '/assets/ring.glb') {
        return { bytes: makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'ring' }]) }
      }
      throw new Error('missing')
    })
    const assets = await loadGeneratorAssets({ readFile }, ['/assets/ring.glb', '/assets/missing.glb'])
    expect(assets['/assets/ring.glb']?.nodes).toHaveLength(1)
    expect(assets['/assets/missing.glb']?.issues[0]?.code).toBe('generator-asset-read')
    expect(readFile).toHaveBeenCalledWith('/assets/missing.glb', 'binary')
  })
})
