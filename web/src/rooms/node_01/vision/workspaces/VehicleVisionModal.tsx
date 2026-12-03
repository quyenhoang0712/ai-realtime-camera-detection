import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei/core/OrbitControls.js'
import * as T from 'three'
import { buildPorscheGT3RS } from '../../../../scene/porscheModel'
import { disposeModel } from '../../../../scene/geometry'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

interface OverlaySettings {
  show2D: boolean
  show3D: boolean
  wireframe: boolean
  axes: boolean
  overlayRef: React.RefObject<HTMLCanvasElement | null>
  onOrientation: (o: { yaw: number; pitch: number; roll: number }) => void
}

function VehicleScene({ show2D, show3D, wireframe, axes, overlayRef, onOrientation }: OverlaySettings) {
  const { camera, size } = useThree()
  const car = useMemo(() => buildPorscheGT3RS(2.2), [])
  const boxHelper = useMemo(() => new T.Box3Helper(new T.Box3(), new T.Color('#87947D')), [])
  const axesHelper = useMemo(() => new T.AxesHelper(0.65), [])
  const bounds = useMemo(() => new T.Box3(), [])
  const lastEmitRef = useRef(0)

  useEffect(() => {
    car.updateWorldMatrix(true, true)
    bounds.setFromObject(car)
    boxHelper.box.copy(bounds)
    return () => {
      disposeModel(car)
      boxHelper.dispose()
      axesHelper.dispose()
    }
  }, [car, bounds, boxHelper, axesHelper])

  useEffect(() => {
    car.traverse(obj => {
      if (!(obj instanceof T.Mesh)) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      mats.forEach(mat => {
        if ('wireframe' in mat) mat.wireframe = wireframe
      })
    })
  }, [car, wireframe])

  useFrame(() => {
    const now = performance.now()
    if (now - lastEmitRef.current > 120) {
      lastEmitRef.current = now
      const dir = new T.Vector3().subVectors(new T.Vector3(0, 0.2, 0), camera.position).normalize()
      const yaw = Math.round(T.MathUtils.radToDeg(Math.atan2(dir.x, dir.z)))
      const pitch = Math.round(T.MathUtils.radToDeg(Math.asin(T.MathUtils.clamp(dir.y, -1, 1))))
      onOrientation({ yaw, pitch, roll: 0 })
    }

    const canvas = overlayRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(size.width * dpr)
    const h = Math.round(size.height * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)
    if (!show2D) return

    car.updateWorldMatrix(true, true)
    bounds.setFromObject(car)
    const corners = [
      new T.Vector3(bounds.min.x, bounds.min.y, bounds.min.z),
      new T.Vector3(bounds.min.x, bounds.min.y, bounds.max.z),
      new T.Vector3(bounds.min.x, bounds.max.y, bounds.min.z),
      new T.Vector3(bounds.min.x, bounds.max.y, bounds.max.z),
      new T.Vector3(bounds.max.x, bounds.min.y, bounds.min.z),
      new T.Vector3(bounds.max.x, bounds.min.y, bounds.max.z),
      new T.Vector3(bounds.max.x, bounds.max.y, bounds.min.z),
      new T.Vector3(bounds.max.x, bounds.max.y, bounds.max.z),
    ]
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const c of corners) {
      c.project(camera)
      const sx = (c.x + 1) * size.width * 0.5
      const sy = (1 - c.y) * size.height * 0.5
      minX = Math.min(minX, sx)
      maxX = Math.max(maxX, sx)
      minY = Math.min(minY, sy)
      maxY = Math.max(maxY, sy)
    }

    const label = 'vehicle_911_gt3rs · illustrative'
    ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace'
    const textW = ctx.measureText(label).width
    const pillW = Math.ceil(textW + 14)
    const pillH = 20
    const pillX = Math.max(6, Math.min(size.width - pillW - 6, minX))
    const pillY = Math.max(6, Math.min(size.height - pillH - 6, minY - pillH - 4))

    ctx.strokeStyle = '#87947D'
    ctx.lineWidth = 1.6
    ctx.strokeRect(minX, minY, maxX - minX, maxY - minY)
    ctx.fillStyle = '#87947D'
    ctx.fillRect(pillX, pillY, pillW, pillH)
    ctx.fillStyle = '#181411'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, pillX + 7, pillY + pillH * 0.5 + 0.5)
  })

  return (
    <>
      <hemisphereLight color="#fff6e6" groundColor="#594438" intensity={1.75} />
      <directionalLight position={[3, 4, 4]} color="#ffebc9" intensity={2.15} />
      <directionalLight position={[-3, 2, -2]} color="#d8c3a5" intensity={0.95} />
      <primitive object={car} />
      {show3D && <primitive object={boxHelper} />}
      {axes && <primitive object={axesHelper} position={[0, 0.02, 0]} />}
      <OrbitControls enablePan={false} target={[0, 0.2, 0]} minDistance={1.05} maxDistance={3.2} />
    </>
  )
}

export default function VehicleVisionModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const [show2D, setShow2D] = useState(true)
  const [show3D, setShow3D] = useState(true)
  const [wireframe, setWireframe] = useState(false)
  const [axes, setAxes] = useState(true)
  const [orientation, setOrientation] = useState({ yaw: 35, pitch: -16, roll: 0 })

  return (
    <WorkspaceDialog
      slug="porsche_model / vehicle_vision"
      title={vi ? 'Porsche 911 GT3 RS — Trình quan sát 3D' : 'Porsche 911 GT3 RS — 3D Vehicle Vision'}
      subtitle={vi ? 'Xoay, phóng to mô hình và minh họa hình học 2D/3D trong không gian camera' : 'Rotate, zoom & inspect 2D/3D spatial perception geometry'}
      wide
    >
      <div className="ws-chip-row">
        <button type="button" className="ws-chip" aria-pressed={show2D} onClick={() => setShow2D(v => !v)}>
          {vi ? '2D Bounding Box' : '2D Bounding Box'}
        </button>
        <button type="button" className="ws-chip" aria-pressed={show3D} onClick={() => setShow3D(v => !v)}>
          {vi ? '3D Bounding Box' : '3D Bounding Box'}
        </button>
        <button type="button" className="ws-chip" aria-pressed={wireframe} onClick={() => setWireframe(v => !v)}>
          {vi ? 'Khung dây (Wireframe)' : 'Wireframe'}
        </button>
        <button type="button" className="ws-chip" aria-pressed={axes} onClick={() => setAxes(v => !v)}>
          {vi ? 'Trục tọa độ XYZ' : 'XYZ Axes'}
        </button>
      </div>

      <div className="ws-viewport-box">
        <Canvas camera={{ position: [1.32, 0.66, 1.48], fov: 35 }} gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}>
          <VehicleScene
            show2D={show2D}
            show3D={show3D}
            wireframe={wireframe}
            axes={axes}
            overlayRef={overlayRef}
            onOrientation={setOrientation}
          />
        </Canvas>
        <canvas ref={overlayRef} className="ws-overlay-canvas" aria-hidden="true" />
      </div>

      <div className="ws-grid">
        <div className="ws-card">
          <h4>{vi ? 'Thông số góc nhìn tương đối' : 'Relative Camera Orientation'}</h4>
          <div className="ws-kv-list">
            <div className="ws-kv"><span className="ws-kv-k">yaw (Y)</span><span className="ws-kv-v">{orientation.yaw}°</span></div>
            <div className="ws-kv"><span className="ws-kv-k">pitch (X)</span><span className="ws-kv-v">{orientation.pitch}°</span></div>
            <div className="ws-kv"><span className="ws-kv-k">roll (Z)</span><span className="ws-kv-v">{orientation.roll}°</span></div>
          </div>
        </div>

        <div className="ws-card">
          <h4>{vi ? 'Cách nhận thức 2D vs 3D' : '2D vs 3D Vehicle Perception'}</h4>
          <p className="ws-muted" style={{ margin: 0 }}>
            {vi
              ? 'Bounding box 2D chiếu cực trị đỉnh lên mặt phẳng màn hình [x_min, y_min, x_max, y_max], trong khi bounding box 3D lưu kích thước thật (l, w, h) và góc hướng (yaw, pitch, roll).'
              : '2D boxes project extreme screen bounds [x_min, y_min, x_max, y_max], whereas 3D boxes preserve physical extent (l, w, h) and heading angles (yaw, pitch, roll).'}
          </p>
          <p className="ws-note">
            {vi
              ? 'Lưu ý minh bạch: Khung 2D/3D ở đây được tính hình học trực tiếp từ mesh 3D để minh họa, không phải suy luận từ mạng nơ-ron.'
              : 'Transparency note: The 2D/3D boxes shown here are geometric projections computed from the 3D mesh for illustration, not neural model inference.'}
          </p>
        </div>
      </div>
    </WorkspaceDialog>
  )
}
