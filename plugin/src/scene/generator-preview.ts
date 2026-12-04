import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export interface GeneratorPreview {
  field: string
  node: number
  object: THREE.Object3D
  /** The validated non-parametric GLB returned by the host or cache. */
  glb: ArrayBuffer
}

type LoadedGltf = Awaited<ReturnType<GLTFLoader['parseAsync']>>

/**
 * GLTFLoader does not expose the source node index on the object. The parser's
 * associations map does; copy it to userData before the scene is cloned.
 */
export function tagGeneratorNodeIndices(gltf: LoadedGltf): void {
  for (const [object, association] of gltf.parser.associations) {
    if (!(object instanceof THREE.Object3D)) continue
    const nodes = (association as { nodes?: number }).nodes
    if (typeof nodes === 'number') object.userData.tenonNodeIndex = nodes
  }
}

export async function loadGeneratorPreview(glb: ArrayBuffer): Promise<THREE.Object3D> {
  const loader = new GLTFLoader()
  const gltf = await loader.parseAsync(glb, '')
  const root = gltf.scene.children.length === 1 ? gltf.scene.children[0]! : gltf.scene
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true
      child.receiveShadow = true
    }
  })
  return root.clone(true)
}

/**
 * Clone the baked source and replace only matching generator nodes' children.
 * Geometries/materials are shared with the source cache, so removed children are
 * not disposed here.
 */
export function applyGeneratorPreviews(
  source: THREE.Object3D,
  previews: GeneratorPreview[] | undefined,
): THREE.Object3D {
  const object = source.clone(true)
  if (!previews || previews.length === 0) return object
  const byIndex = new Map<number, THREE.Object3D>()
  object.traverse((child) => {
    const index = child.userData?.tenonNodeIndex
    if (typeof index === 'number') byIndex.set(index, child)
  })
  for (const preview of previews) {
    const wrapper = byIndex.get(preview.node)
    if (!wrapper) continue
    for (const child of [...wrapper.children]) wrapper.remove(child)
    wrapper.add(preview.object.clone(true))
  }
  return object
}
