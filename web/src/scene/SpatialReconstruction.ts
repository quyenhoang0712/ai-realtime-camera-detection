import * as T from 'three'
import type { ReconstructionStage } from '../transition/types'

interface MeshSnapshot {
  mesh: T.Mesh
  originalMaterial: T.Material | T.Material[]
  originalVisible: boolean
  isGlass: boolean
  revealThreshold: number
}

export interface ReconstructionUpdateResult {
  lightScale: number
  shadowScale: number
  emissiveScale: number
  screenOpacity: number
  active: boolean
}

const EDGE_VERTEX_SHADER = /* glsl */ `
attribute float aOrder;
varying float vOrder;

void main() {
  vOrder = aOrder;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const EDGE_FRAGMENT_SHADER = /* glsl */ `
uniform float uScan;
uniform float uOpacity;
uniform vec3 uBaseColor;
uniform vec3 uLeadColor;

varying float vOrder;

void main() {
  float delta = uScan - vOrder;
  if (delta < 0.0) discard;
  float edgeFade = clamp(delta * 5.5, 0.0, 1.0);
  float scanGlow = exp(-pow(delta * 7.0, 2.0));
  vec3 col = mix(uBaseColor, uLeadColor, scanGlow * 0.72);
  gl_FragColor = vec4(col, uOpacity * edgeFade);
}
`

function isTransparentGlassMaterial(mat: T.Material | T.Material[]): boolean {
  const first = Array.isArray(mat) ? mat[0] : mat
  if (!first) return false
  if ('transmission' in first && typeof (first as T.MeshPhysicalMaterial).transmission === 'number') {
    if ((first as T.MeshPhysicalMaterial).transmission > 0.1) return true
  }
  return Boolean(first.transparent && first.opacity < 0.85)
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return 1 - Math.pow(1 - c, 3)
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2
}

/**
 * Manages the non-destructive architectural Spatial Reconstruction transition
 * directly on the existing `room` and `monitor` Three.js object hierarchies.
 */
export class SpatialReconstructionController {
  private readonly snapshots: MeshSnapshot[] = []
  private readonly clayOpaqueMat: T.MeshStandardMaterial
  private readonly clayGlassMat: T.MeshStandardMaterial
  private readonly edgeMaterial: T.ShaderMaterial
  private readonly edgeGeometry: T.BufferGeometry
  private readonly edgeMesh: T.LineSegments
  private readonly floorGrid: T.GridHelper
  private readonly group: T.Group
  private readonly baseClayColor = new T.Color('#463C32')
  private readonly targetClayColor = new T.Color('#7C6955')
  private disposed = false
  private restored = false

  constructor(
    private readonly parentScene: T.Scene,
    room: T.Group,
    monitor: T.Group,
    lowTier: boolean,
  ) {
    this.group = new T.Group()
    this.group.name = 'spatial-reconstruction-overlay'

    this.clayOpaqueMat = new T.MeshStandardMaterial({
      color: '#463C32',
      roughness: 0.9,
      metalness: 0.04,
      transparent: true,
      opacity: 0,
    })
    this.clayGlassMat = new T.MeshStandardMaterial({
      color: '#6E6153',
      roughness: 0.28,
      metalness: 0.06,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })

    // Subtle architectural drafting floor grid
    this.floorGrid = new T.GridHelper(10.8, 28, '#A59277', '#5C4F41')
    this.floorGrid.position.set(0, 0.004, 0)
    const gridMats = Array.isArray(this.floorGrid.material)
      ? this.floorGrid.material
      : [this.floorGrid.material]
    for (const m of gridMats) {
      m.transparent = true
      m.opacity = 0
      m.depthWrite = false
    }
    this.group.add(this.floorGrid)

    // Snapshot all meshes & batch structural architectural edges
    const posChunks: number[] = []
    const orderChunks: number[] = []
    const box = new T.Box3()
    const center = new T.Vector3()
    const sizeVec = new T.Vector3()
    const vTemp = new T.Vector3()
    const instanceMatrix = new T.Matrix4()
    const composedMatrix = new T.Matrix4()

    room.updateWorldMatrix(true, true)
    monitor.updateWorldMatrix(true, true)

    const edgeThresholdDeg = lowTier ? 28 : 22
    const maxEdgeVertices = lowTier ? 44000 : 92000
    let vertexCountTotal = 0

    const collectFromRoot = (root: T.Group) => {
      root.traverse(obj => {
        if (!('isMesh' in obj && (obj as T.Mesh).isMesh)) return
        const mesh = obj as T.Mesh
        // Skip decorative steam sprites from wireframe/clay override
        if (mesh.parent?.name === 'steam' || ('isMeshBasicMaterial' in mesh.material && (mesh.material as T.MeshBasicMaterial).transparent && (mesh.material as T.MeshBasicMaterial).opacity < 0.35)) {
          return
        }

        box.setFromObject(mesh)
        box.getCenter(center)
        box.getSize(sizeVec)

        const isGlass = isTransparentGlassMaterial(mesh.material)
        const heightOrder = T.MathUtils.clamp(center.y / 3.4, 0, 1)
        const radialOrder = T.MathUtils.clamp((center.x + center.z + 6.5) / 13.0, 0, 1)
        const sizeBias = Math.max(sizeVec.x, sizeVec.y, sizeVec.z) > 2.2 ? -0.18 : 0.06
        const revealThreshold = T.MathUtils.clamp(
          heightOrder * 0.45 + radialOrder * 0.45 + sizeBias,
          0.02,
          0.94,
        )

        this.snapshots.push({
          mesh,
          originalMaterial: mesh.material,
          originalVisible: mesh.visible,
          isGlass,
          revealThreshold,
        })

        // Extract crisp structural silhouette edges into a single batched LineSegments buffer
        if (vertexCountTotal >= maxEdgeVertices) return
        const triVerts = mesh.geometry.attributes.position?.count ?? 0
        if (triVerts > (lowTier ? 2800 : 9000)) return
        const maxDim = Math.max(sizeVec.x, sizeVec.y, sizeVec.z)
        if (lowTier && maxDim < 0.06) return

        const edges = new T.EdgesGeometry(mesh.geometry, edgeThresholdDeg)
        const posAttr = edges.attributes.position
        if (posAttr && posAttr.count > 0) {
          const isInstanced = 'isInstancedMesh' in mesh && Boolean((mesh as T.InstancedMesh).isInstancedMesh)
          if (isInstanced) {
            const inst = mesh as T.InstancedMesh
            const count = Math.min(inst.count, 40)
            for (let k = 0; k < count && vertexCountTotal < maxEdgeVertices; k++) {
              inst.getMatrixAt(k, instanceMatrix)
              composedMatrix.multiplyMatrices(mesh.matrixWorld, instanceMatrix)
              for (let i = 0; i < posAttr.count; i++) {
                vTemp.fromBufferAttribute(posAttr, i).applyMatrix4(composedMatrix)
                posChunks.push(vTemp.x, vTemp.y, vTemp.z)
                const vOrder = T.MathUtils.clamp(
                  (vTemp.y / 3.5) * 0.55 + ((vTemp.x + vTemp.z + 6.5) / 13.0) * 0.45,
                  0,
                  1,
                )
                orderChunks.push(vOrder)
              }
              vertexCountTotal += posAttr.count
            }
          } else {
            for (let i = 0; i < posAttr.count; i++) {
              vTemp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld)
              posChunks.push(vTemp.x, vTemp.y, vTemp.z)
              const vOrder = T.MathUtils.clamp(
                (vTemp.y / 3.5) * 0.55 + ((vTemp.x + vTemp.z + 6.5) / 13.0) * 0.45,
                0,
                1,
              )
              orderChunks.push(vOrder)
            }
            vertexCountTotal += posAttr.count
          }
        }
        edges.dispose()
      })
    }

    collectFromRoot(room)
    collectFromRoot(monitor)

    this.edgeGeometry = new T.BufferGeometry()
    this.edgeGeometry.setAttribute('position', new T.Float32BufferAttribute(posChunks, 3))
    this.edgeGeometry.setAttribute('aOrder', new T.Float32BufferAttribute(orderChunks, 1))

    this.edgeMaterial = new T.ShaderMaterial({
      uniforms: {
        uScan: { value: 0 },
        uOpacity: { value: 0 },
        uBaseColor: { value: new T.Color('#D6C2A3') },
        uLeadColor: { value: new T.Color('#F7EFE2') },
      },
      vertexShader: EDGE_VERTEX_SHADER,
      fragmentShader: EDGE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    })

    this.edgeMesh = new T.LineSegments(this.edgeGeometry, this.edgeMaterial)
    this.edgeMesh.renderOrder = 5
    this.group.add(this.edgeMesh)

    this.parentScene.add(this.group)
  }

  private setAllToClay(): void {
    for (const snap of this.snapshots) {
      snap.mesh.material = snap.isGlass ? this.clayGlassMat : this.clayOpaqueMat
    }
  }

  restoreAllOriginals(): void {
    if (this.restored) return
    this.restored = true
    for (const snap of this.snapshots) {
      snap.mesh.material = snap.originalMaterial
      snap.mesh.visible = snap.originalVisible
    }
  }

  update(stage: ReconstructionStage, stageProgress01: number): ReconstructionUpdateResult {
    if (this.disposed || stage === 'active') {
      this.restoreAllOriginals()
      return { lightScale: 1, shadowScale: 1, emissiveScale: 1, screenOpacity: 1, active: true }
    }

    if (stage === 'hidden') {
      this.setAllToClay()
      this.clayOpaqueMat.opacity = 0
      this.clayGlassMat.opacity = 0
      this.edgeMaterial.uniforms.uScan.value = 0
      this.edgeMaterial.uniforms.uOpacity.value = 0
      this.setGridOpacity(0)
      return { lightScale: 0.28, shadowScale: 0, emissiveScale: 0, screenOpacity: 0, active: false }
    }

    const u = Math.max(0, Math.min(1, stageProgress01))

    if (stage === 'wireframe') {
      this.restored = false
      this.setAllToClay()
      const scan = 0.14 + easeOutCubic(u) * 1.06
      const edgeAlpha = Math.min(0.92, easeOutCubic(u * 2.4) * 0.92)
      const gridAlpha = Math.min(0.48, easeOutCubic(u * 2.8) * 0.48)
      const clayFade = u > 0.28 ? easeInOutQuad((u - 0.28) / 0.72) * 0.96 : 0

      this.edgeMaterial.uniforms.uScan.value = scan
      this.edgeMaterial.uniforms.uOpacity.value = edgeAlpha
      this.setGridOpacity(gridAlpha)
      this.clayOpaqueMat.opacity = clayFade
      this.clayOpaqueMat.color.set('#52463A')
      this.clayGlassMat.opacity = clayFade * 0.3

      return { lightScale: 0.44, shadowScale: 0, emissiveScale: 0, screenOpacity: 0, active: false }
    }

    if (stage === 'materials') {
      this.restored = false
      const sweep = easeInOutQuad(u)
      this.clayOpaqueMat.opacity = 1
      this.clayGlassMat.opacity = 0.34
      // Warm clay tone slightly ahead of material swap for seamless blending
      this.clayOpaqueMat.color.copy(this.baseClayColor).lerp(this.targetClayColor, sweep)

      for (const snap of this.snapshots) {
        if (sweep >= snap.revealThreshold) {
          snap.mesh.material = snap.originalMaterial
        } else {
          snap.mesh.material = snap.isGlass ? this.clayGlassMat : this.clayOpaqueMat
        }
      }

      this.edgeMaterial.uniforms.uScan.value = 1.2
      this.edgeMaterial.uniforms.uOpacity.value = T.MathUtils.lerp(0.82, 0.24, sweep)
      this.setGridOpacity(T.MathUtils.lerp(0.38, 0.2, sweep))

      return {
        lightScale: T.MathUtils.lerp(0.38, 0.62, sweep),
        shadowScale: sweep * 0.25,
        emissiveScale: sweep * 0.35,
        screenOpacity: sweep > 0.6 ? (sweep - 0.6) / 0.4 : 0,
        active: false,
      }
    }

    // stage === 'lighting'
    this.restoreAllOriginals()
    const cal = easeOutCubic(u)
    this.edgeMaterial.uniforms.uScan.value = 1.2
    this.edgeMaterial.uniforms.uOpacity.value = T.MathUtils.lerp(0.24, 0, cal)
    this.setGridOpacity(T.MathUtils.lerp(0.2, 0, cal))

    return {
      lightScale: T.MathUtils.lerp(0.62, 1.0, cal),
      shadowScale: T.MathUtils.lerp(0.25, 1.0, cal),
      emissiveScale: T.MathUtils.lerp(0.35, 1.0, cal),
      screenOpacity: 1,
      active: false,
    }
  }

  private setGridOpacity(opacity: number): void {
    const mats = Array.isArray(this.floorGrid.material)
      ? this.floorGrid.material
      : [this.floorGrid.material]
    for (const m of mats) {
      m.opacity = opacity
    }
    this.floorGrid.visible = opacity > 0.004
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.restoreAllOriginals()
    this.parentScene.remove(this.group)
    this.edgeGeometry.dispose()
    this.edgeMaterial.dispose()
    this.clayOpaqueMat.dispose()
    this.clayGlassMat.dispose()
    this.floorGrid.geometry.dispose()
    const mats = Array.isArray(this.floorGrid.material)
      ? this.floorGrid.material
      : [this.floorGrid.material]
    for (const m of mats) m.dispose()
  }
}
