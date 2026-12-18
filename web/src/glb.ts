import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Scene,
} from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { paintColor, type Display } from './model'

// Export the edited surface mesh, independent of the viewer's wire/point shading.
// Rotate the root so the model's +Z axis is up in glTF's +Y-up convention.
export async function glb(parts: Display[], paint: string) {
  const scene = new Scene()
  const model = new Group()
  model.name = 'AircraftPlot'
  model.rotation.x = -Math.PI / 2
  scene.add(model)
  const groups = new Map<string, Group>()
  const materials = new Map<string, MeshStandardMaterial>()
  for (const part of parts) {
    let parent = groups.get(part.group)
    if (!parent) {
      parent = new Group()
      parent.name = part.group
      groups.set(part.group, parent)
      model.add(parent)
    }
    let material = materials.get(part.material)
    if (!material) {
      material = new MeshStandardMaterial({
        color: paintColor(part.material, paint),
        side: DoubleSide,
        metalness: 0.06,
        roughness: 0.55,
      })
      material.name = part.material
      materials.set(part.material, material)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(part.xyz, 3))
    geometry.setIndex(new BufferAttribute(part.indices, 1))
    geometry.computeVertexNormals()
    const mesh = new Mesh(geometry, material)
    mesh.name = part.group + '_' + part.material
    parent.add(mesh)
  }
  const data = await new GLTFExporter().parseAsync(scene, { binary: true })
  if (!(data instanceof ArrayBuffer)) throw new Error('Unexpected glTF output')
  return new Blob([data], { type: 'model/gltf-binary' })
}
