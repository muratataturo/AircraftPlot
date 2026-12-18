import * as THREE from 'three'
import { paintColor, type Display, type Settings } from './model'
import { prepare, type Projection } from './project'
import { software } from './software'

// One geometry per component/material pair. Reusing buffers keeps dragging
// the dimension controls independent of network round-trips and GPU allocation.
export class Renderer {
  private gl?: THREE.WebGLRenderer
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 600)
  private scene = new THREE.Scene()
  private root = new THREE.Group()
  private data?: Display[]
  private mode = ''
  private paint = ''
  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const context = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    })
    if (!context) {
      canvas.dataset.renderer = 'cpu'
      return
    }
    this.gl = new THREE.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    canvas.dataset.renderer = 'webgl'
    this.scene.add(this.root)
    const hemi = new THREE.HemisphereLight(0xf2f6ff, 0x98afd3, 1.43)
    hemi.position.set(0, 0, 1)
    const key = new THREE.DirectionalLight(0xfffdfa, 1.86)
    key.position.set(-5, -4, 9)
    const rim = new THREE.DirectionalLight(0xcddfff, 0.9)
    rim.position.set(5, 6, 2)
    this.scene.add(hemi, key, rim)
  }
  private clear() {
    for (const item of this.root.children) {
      if (item instanceof THREE.Mesh || item instanceof THREE.Points) {
        item.geometry.dispose()
        item.material.dispose()
      }
    }
    this.root.clear()
  }
  render(parts: Display[], s: Settings, view: Projection, dpr: number) {
    if (!this.gl) {
      const ctx = prepare(this.canvas, view, dpr)
      software(ctx, parts, s, view, dpr)
      return
    }
    const { w, h, scale, cx, cy, eye, up } = view
    const { gl, camera, root } = this
    if (gl.getPixelRatio() !== dpr) gl.setPixelRatio(dpr)
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr))
      gl.setSize(w, h, false)
    camera.left = -cx / scale
    camera.right = (w - cx) / scale
    camera.top = cy / scale
    camera.bottom = (cy - h) / scale
    camera.position.set(...eye).multiplyScalar(190)
    camera.up.set(...up)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    const mode = s.mode + (s.dark ? 'night' : '')
    if (
      mode !== this.mode ||
      this.paint !== s.paint ||
      this.data?.[0]?.positions !== parts[0]?.positions
    ) {
      this.clear()
      for (const part of parts) {
        const geometry = new THREE.BufferGeometry()
        geometry.setIndex(new THREE.BufferAttribute(part.indices, 1))
        const color = paintColor(part.material, s.paint)
        const plain = ['shell', 'metal', 'rim', 'wing'].includes(part.material)
        const lineColor = plain ? (s.dark ? '#b8cee6' : '#5b759b') : s.dark ? '#68b1ff' : color
        const draw =
          s.mode === 'points'
            ? new THREE.Points(
                geometry,
                new THREE.PointsMaterial({ color: lineColor, size: 1.6, sizeAttenuation: false }),
              )
            : new THREE.Mesh(
                geometry,
                s.mode === 'wire'
                  ? new THREE.MeshBasicMaterial({
                      color: lineColor,
                      wireframe: true,
                      transparent: true,
                      opacity: 0.68,
                      side: THREE.DoubleSide,
                    })
                  : new THREE.MeshStandardMaterial({
                      color,
                      side: THREE.DoubleSide,
                      roughness:
                        part.material === 'glass' ? 0.22 : part.material === 'wing' ? 0.78 : 0.53,
                      metalness: part.material === 'rim' ? 0.26 : 0.06,
                    }),
              )
        draw.name = part.group
        draw.frustumCulled = false
        root.add(draw)
      }
      this.data = undefined
      this.mode = mode
      this.paint = s.paint
    }
    root.children.forEach((obj, i) => {
      obj.visible = !s.hidden.includes(obj.name)
      if (this.data === parts) return
      const geom = (obj as THREE.Mesh).geometry
      const position = geom.getAttribute('position')
      if (position) {
        position.array.set(parts[i].xyz)
        position.needsUpdate = true
      } else geom.setAttribute('position', new THREE.BufferAttribute(parts[i].xyz.slice(), 3))
      if (s.mode === 'solid') geom.computeVertexNormals()
      geom.computeBoundingSphere()
    })
    this.data = parts
    gl.render(this.scene, camera)
  }
  dispose() {
    this.clear()
    this.gl?.dispose()
  }
}
