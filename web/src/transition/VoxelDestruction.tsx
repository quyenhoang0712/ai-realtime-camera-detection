import { useEffect, useRef } from 'react'
import * as T from 'three'
import type { CapturedTerminal } from './TerminalCapture'
import { VoxelCollapseSimulation } from './PhysicsCollapse'
import type { QualityProfile } from './AdaptiveQuality'

interface VoxelDestructionProps {
  capture: CapturedTerminal
  quality: QualityProfile
  collapseDurationMs: number
  onFirstFrameRendered?: () => void
  onVoxelImpact?: (intensity: number) => void
  onContextLost?: () => void
}

const VERTEX_SHADER = /* glsl */ `
attribute vec4 aUvRect;
attribute vec3 aSideColor;

varying vec2 vLocalUv;
varying vec3 vLocalNormal;
varying vec3 vWorldNormal;
varying vec4 vUvRect;
varying vec3 vSideColor;

void main() {
  vLocalUv = uv;
  vLocalNormal = normal;
  vUvRect = aUvRect;
  vSideColor = aSideColor;

  mat4 modelMat = modelMatrix * instanceMatrix;
  vWorldNormal = normalize(mat3(modelMat) * normal);
  gl_Position = projectionMatrix * viewMatrix * modelMat * vec4(position, 1.0);
}
`

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uLitMix;

varying vec2 vLocalUv;
varying vec3 vLocalNormal;
varying vec3 vWorldNormal;
varying vec4 vUvRect;
varying vec3 vSideColor;

void main() {
  vec3 lightDir = normalize(vec3(0.45, 0.82, 0.58));
  float ndotl = max(dot(normalize(vWorldNormal), lightDir), 0.0);
  float hemi = 0.5 + 0.5 * vWorldNormal.y;
  float shade = 0.48 + 0.34 * ndotl + 0.18 * hemi;

  // Front face (+Z in local box space) samples the captured Terminal DOM region.
  if (vLocalNormal.z > 0.5) {
    vec2 texUv = vec2(
      vUvRect.x + vLocalUv.x * vUvRect.z,
      vUvRect.y + vLocalUv.y * vUvRect.w
    );
    vec4 texColor = texture2D(uMap, texUv);
    if (texColor.a < 0.05) discard;
    vec3 litFront = texColor.rgb * mix(1.0, 0.78 + 0.28 * ndotl, uLitMix);
    gl_FragColor = vec4(litFront, texColor.a);
    return;
  }

  // Side, top, bottom, and back faces carry depth-shaded material colors matching the cell.
  vec3 sideLit = vSideColor * mix(0.92, shade, uLitMix);
  gl_FragColor = vec4(sideLit, 1.0);
}
`

export default function VoxelDestruction({
  capture,
  quality,
  collapseDurationMs,
  onFirstFrameRendered,
  onVoxelImpact,
  onContextLost,
}: VoxelDestructionProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const impactRef = useRef(onVoxelImpact)
  impactRef.current = onVoxelImpact
  const firstFrameRef = useRef(onFirstFrameRendered)
  firstFrameRef.current = onFirstFrameRendered
  const contextLostRef = useRef(onContextLost)
  contextLostRef.current = onContextLost

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: quality.antialias,
        powerPreference: 'high-performance',
      })
    } catch {
      contextLostRef.current?.()
      return
    }

    const handleLost = (e: Event) => {
      e.preventDefault()
      contextLostRef.current?.()
    }
    canvas.addEventListener('webglcontextlost', handleLost)

    const vw = window.innerWidth
    const vh = window.innerHeight
    renderer.setPixelRatio(quality.dpr)
    renderer.setSize(vw, vh, false)
    renderer.setClearColor(0x000000, 0)

    const fov = 42
    const cameraZ = 10
    const frontZ = 0
    const camera = new T.PerspectiveCamera(fov, vw / Math.max(1, vh), 0.1, 45)
    camera.position.set(0, 0, cameraZ)
    camera.lookAt(0, 0, 0)

    const dist = cameraZ - frontZ
    const worldViewHeight = 2 * dist * Math.tan(T.MathUtils.degToRad(fov / 2))
    const pxToWorld = worldViewHeight / Math.max(1, vh)

    const { rect, cols, rows, sideColors } = capture
    const worldW = rect.width * pxToWorld
    const worldH = rect.height * pxToWorld
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const worldCenterX = (cx - vw / 2) * pxToWorld
    const worldCenterY = (vh / 2 - cy) * pxToWorld

    const cellW = worldW / cols
    const cellH = worldH / rows
    const cellD = Math.min(cellW, cellH) * 0.94
    const floorY = -worldViewHeight * 0.45

    const texture = new T.CanvasTexture(capture.canvas)
    texture.colorSpace = T.NoColorSpace
    texture.minFilter = T.LinearFilter
    texture.magFilter = T.LinearFilter
    texture.generateMipmaps = false
    texture.needsUpdate = true

    const geometry = new T.BoxGeometry(cellW, cellH, cellD)
    const count = cols * rows
    const uvRects = new Float32Array(count * 4)
    const uStep = 1 / cols
    const vStep = 1 / rows

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const idx = row * cols + col
        const i4 = idx * 4
        // CanvasTexture has flipY = true by default: row 0 (top) corresponds to v = 1 - vStep..1
        uvRects[i4] = col * uStep
        uvRects[i4 + 1] = 1 - (row + 1) * vStep
        uvRects[i4 + 2] = uStep
        uvRects[i4 + 3] = vStep
      }
    }

    geometry.setAttribute('aUvRect', new T.InstancedBufferAttribute(uvRects, 4))
    geometry.setAttribute('aSideColor', new T.InstancedBufferAttribute(sideColors, 3))

    const material = new T.ShaderMaterial({
      uniforms: {
        uMap: { value: texture },
        uLitMix: { value: 0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
    })

    const mesh = new T.InstancedMesh(geometry, material, count)
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)

    const scene = new T.Scene()
    scene.add(mesh)

    const sim = new VoxelCollapseSimulation({
      cols,
      rows,
      worldCenterX,
      worldCenterY,
      worldW,
      worldH,
      frontZ,
      cellW,
      cellH,
      cellD,
      floorY,
      durationSec: Math.max(1.2, collapseDurationMs / 1000),
      onImpact: quality.enableAudioImpact ? intensity => impactRef.current?.(intensity) : undefined,
    })

    const dummyPos = new T.Vector3()
    const dummyEuler = new T.Euler()
    const dummyQuat = new T.Quaternion()
    const dummyScale = new T.Vector3()
    const mat4 = new T.Matrix4()

    const syncMatrices = () => {
      for (let idx = 0; idx < count; idx++) {
        const s = sim.scale[idx]
        if (s <= 0.001) {
          mat4.makeScale(0, 0, 0)
          mesh.setMatrixAt(idx, mat4)
          continue
        }
        const i3 = idx * 3
        dummyPos.set(sim.pos[i3], sim.pos[i3 + 1], sim.pos[i3 + 2])
        dummyEuler.set(sim.rot[i3], sim.rot[i3 + 1], sim.rot[i3 + 2])
        dummyQuat.setFromEuler(dummyEuler)
        dummyScale.set(s, s, s)
        mat4.compose(dummyPos, dummyQuat, dummyScale)
        mesh.setMatrixAt(idx, mat4)
      }
      mesh.instanceMatrix.needsUpdate = true
    }

    // Render frame 0 synchronously so DOM Terminal -> 3D Voxels swap has zero jump.
    syncMatrices()
    renderer.render(scene, camera)
    firstFrameRef.current?.()

    let rafId = 0
    let lastTime = performance.now()
    const startTime = lastTime

    const animate = (now: number) => {
      const dt = (now - lastTime) / 1000
      lastTime = now
      const elapsedSec = (now - startTime) / 1000
      material.uniforms.uLitMix.value = Math.min(1, elapsedSec / 0.28)

      const remaining = sim.step(dt)
      syncMatrices()
      renderer.render(scene, camera)

      if (remaining > 0) {
        rafId = window.requestAnimationFrame(animate)
      }
    }

    rafId = window.requestAnimationFrame(animate)

    const onResize = () => {
      const w = window.innerWidth
      const h = window.innerHeight
      camera.aspect = w / Math.max(1, h)
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
    }
    window.addEventListener('resize', onResize)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      canvas.removeEventListener('webglcontextlost', handleLost)
      scene.remove(mesh)
      geometry.dispose()
      material.dispose()
      texture.dispose()
      renderer.dispose()
    }
  }, [capture, quality, collapseDurationMs])

  return (
    <canvas
      ref={canvasRef}
      className="voxel-collapse-canvas"
      aria-hidden="true"
    />
  )
}
