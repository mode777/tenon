import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { makeGeneratorGlb, sampleGeneratorPayload } from '../core/generator.fixtures'
import {
  applyGeneratorPreviews,
  loadGeneratorPreview,
  tagGeneratorNodeIndices,
} from './generator-preview'

describe('generator previews', () => {
  it('replaces only the matching wrapper children and leaves the source intact', () => {
    const source = new THREE.Group()
    const wrapper = new THREE.Group()
    wrapper.userData.tenonNodeIndex = 0
    const baked = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
    baked.name = 'baked'
    wrapper.add(baked)
    source.add(wrapper)

    const previewObject = new THREE.Group()
    previewObject.name = 'preview'
    const applied = applyGeneratorPreviews(source, [
      { field: 'mesh', node: 0, object: previewObject, glb: new ArrayBuffer(1) },
    ])
    expect(applied.getObjectByName('baked')).toBeUndefined()
    expect(applied.getObjectByName('preview')).toBeTruthy()
    expect(source.getObjectByName('baked')).toBeTruthy()
  })

  it('enables shadow casting and receiving on attached preview meshes like other assets', async () => {
    const previewObject = await loadGeneratorPreview(makeGeneratorGlb([]))
    const source = new THREE.Group()
    const wrapper = new THREE.Group()
    wrapper.userData.tenonNodeIndex = 0
    source.add(wrapper)
    const applied = applyGeneratorPreviews(source, [
      { field: 'mesh', node: 0, object: previewObject, glb: new ArrayBuffer(1) },
    ])
    const meshes: THREE.Mesh[] = []
    applied.traverse((child) => {
      if (child instanceof THREE.Mesh) meshes.push(child)
    })
    expect(meshes.length).toBeGreaterThan(0)
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(true)
      expect(mesh.receiveShadow).toBe(true)
    }
  })

  it('tags generator node indices from GLTFLoader associations', async () => {
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(
      makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'ring' }]),
      '',
    )
    tagGeneratorNodeIndices(gltf)
    const wrapper = gltf.scene.getObjectByName('ring')
    expect(wrapper?.userData.tenonNodeIndex).toBe(0)
  })
})
