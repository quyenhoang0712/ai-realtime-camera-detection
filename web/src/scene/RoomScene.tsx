import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei/core/OrbitControls.js'
import { Html } from '@react-three/drei/web/Html.js'
import type { ComponentRef } from 'react'
import * as T from 'three'
import { makeMonitor, makeRoom, monitorPosition, monitorYaw } from './room'
import { disposeModel } from './geometry'
import { roomLight } from './lighting'
import { MonitorOS } from '../rooms/node_01/vision/MonitorOS'
import type { VisionContextValue } from '../rooms/node_01/vision/VisionContext'
import { INTERACTIVE_REGISTRY, type InteractiveId } from '../rooms/node_01/vision/interactions'

export type View = 'room' | 'focusing' | 'focused' | 'returning'
export type RoomCommand = 'closer' | 'farther' | 'reset'

interface SceneProps {
  visible?: boolean
  paused?: boolean
  view: View
  vision: VisionContextValue
  commandRef: RefObject<((command: RoomCommand) => void) | null>
  markerRef: RefObject<HTMLDivElement | null>
  tooltipRef: RefObject<HTMLDivElement | null>
  onMonitorHover?: (hovered: boolean) => void
  onHoverInteractive?: (id: InteractiveId | null) => void
  onSelectInteractive?: (id: InteractiveId) => void
  onFocusMonitor: () => void
  onArrive: (view: 'focused' | 'room') => void
  onZoom: (percent: number) => void
  onReady: () => void
}

const roomCenter = new T.Vector3(0, 1.68, 0)
const homePosition = roomCenter.clone().add(new T.Vector3(8.15, 6.9, 9.75))
const displayCenter = new T.Vector3(...monitorPosition).add(new T.Vector3(0, .035, .15))
const closePosition = displayCenter.clone().add(new T.Vector3(Math.sin(monitorYaw) * 5, .05, Math.cos(monitorYaw) * 5))
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const coarsePointer = () => window.matchMedia('(hover: none), (pointer: coarse)').matches

function findInteractiveId(object: T.Object3D | null): InteractiveId | null {
  let cursor: T.Object3D | null = object
  while (cursor) {
    const id = cursor.userData?.interactiveId as InteractiveId | undefined
    if (id && id in INTERACTIVE_REGISTRY) return id
    cursor = cursor.parent
  }
  return null
}

interface Pose { eye: T.Vector3; target: T.Vector3; zoom: number }
interface Move { from: Pose; to: Pose; start: number; duration: number; arrival?: 'room' | 'focused' }

const NEUTRAL_WARM = new T.Color('#fff4e2')
const AMBER_WARM = new T.Color('#ffb879')

function SceneContent({
  visible = true,
  paused = false,
  view,
  vision,
  commandRef,
  markerRef,
  tooltipRef,
  onMonitorHover,
  onHoverInteractive,
  onSelectInteractive,
  onFocusMonitor,
  onArrive,
  onZoom,
  onReady,
}: SceneProps) {
  const { camera: rawCamera, size, invalidate, gl } = useThree()
  const camera = rawCamera as T.OrthographicCamera
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const move = useRef<Move | null>(null)
  const saved = useRef<Pose | null>(null)
  const hover = useRef(false)
  const hoveredIdRef = useRef<InteractiveId | null>(null)
  const lastPercent = useRef(100)

  const keyLightRef = useRef<T.DirectionalLight>(null)
  const { room, updateWindow, clockFace, lampBulb, laptopDisplay, steamGroup } = useMemo(makeRoom, [])
  const { monitor, display, lightBarStrip } = useMemo(makeMonitor, [])
  const projected = useMemo(() => new T.Vector3(), [])
  const { lightBarOn, deskLampOn, warmth, brightness } = vision.lighting
  const mood = roomLight[vision.daypart]
  const warmColor = useMemo(() => NEUTRAL_WARM.clone().lerp(AMBER_WARM, warmth), [warmth])
  const sunlight = useMemo(
    () => new T.Color(mood.sun).multiply(new T.Color('white').lerp(AMBER_WARM, warmth * .26)),
    [mood, warmth],
  )
  const lastMetricEmitRef = useRef(0)
  const frameAvgRef = useRef(16.6)
  const lastFrameAtRef = useRef(0)

  const isPortrait = size.width < size.height && size.width < 680
  const zoom = isPortrait
    ? Math.min(size.width * .84 / 8.28, size.height * .84 / 7.60)
    : Math.min(size.width * (size.width < 650 ? .88 : .80) / 7.78, size.height * .90 / 7.33)
  const closeZoom = Math.min(size.width * (isPortrait ? .88 : .84) / 1.83, size.height * .76 / 1.13)

  const syncMarkerPosition = () => {
    if (!markerRef.current) return
    projected.set(monitorPosition[0] + .82, monitorPosition[1] + .30, monitorPosition[2] + .16).project(camera)
    markerRef.current.style.setProperty('--anchor-x', ((projected.x + 1) * size.width / 2) + 'px')
    markerRef.current.style.setProperty('--anchor-y', ((1 - projected.y) * size.height / 2) + 'px')
  }

  const syncTooltipPosition = () => {
    const id = hoveredIdRef.current
    if (!tooltipRef.current || !id) return
    const meta = INTERACTIVE_REGISTRY[id]
    projected.set(...meta.anchor).project(camera)
    const x = T.MathUtils.clamp((projected.x + 1) * size.width / 2, 72, Math.max(72, size.width - 72))
    const y = T.MathUtils.clamp((1 - projected.y) * size.height / 2, 56, Math.max(56, size.height - 64))
    tooltipRef.current.style.setProperty('--tip-x', `${x}px`)
    tooltipRef.current.style.setProperty('--tip-y', `${y}px`)
  }

  useEffect(() => {
    onReady()
    return () => {
      disposeModel(room)
      disposeModel(monitor)
      gl.domElement.style.cursor = ''
    }
  }, [room, monitor, onReady, gl])

  // Live retro flip clock update (paused while room is hidden/paused or tab inactive)
  useEffect(() => {
    if (!visible || paused) return
    let lastStamp = ''
    const tick = () => {
      if (document.hidden) return
      const now = new Date()
      const stamp = `${vision.clock24h ? '24' : '12'}:${now.getHours()}:${now.getMinutes()}`
      if (stamp !== lastStamp) {
        lastStamp = stamp
        clockFace.update(vision.clock24h)
        invalidate()
      }
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [clockFace, vision.clock24h, visible, paused, invalidate])

  // The shadow camera is static between periods. Re-bake only when the sun moves.
  useLayoutEffect(() => {
    if (keyLightRef.current) keyLightRef.current.shadow.needsUpdate = true
    updateWindow(vision.daypart)
    gl.toneMappingExposure = mood.exposure
    laptopDisplay.emissiveIntensity = mood.laptop
    invalidate()
  }, [vision.daypart, mood, gl, laptopDisplay, updateWindow, invalidate])

  useLayoutEffect(() => {
    lampBulb.emissive.copy(warmColor)
    lampBulb.emissiveIntensity = deskLampOn ? mood.lamp * brightness : .025
    lightBarStrip.emissive.copy(warmColor)
    lightBarStrip.emissiveIntensity = lightBarOn ? mood.bar * brightness : .025
    invalidate()
  }, [mood, lightBarOn, deskLampOn, brightness, warmColor, lampBulb, lightBarStrip, invalidate])

  // Gentle coffee steam drift while visible, unpaused, and tab visible
  useEffect(() => {
    if (!visible || paused || vision.decorativePaused || reducedMotion()) {
      steamGroup.visible = !vision.decorativePaused
      invalidate()
      return
    }
    steamGroup.visible = true
    let phase = 0
    const timer = window.setInterval(() => {
      if (document.hidden) return
      phase += 0.18
      steamGroup.children.forEach((child, idx) => {
        const mesh = child as T.Mesh
        mesh.position.y = 0.172 + idx * 0.025 + Math.sin(phase + idx * 1.4) * 0.012
        mesh.position.x = (idx - 1) * 0.021 + Math.cos(phase * 0.8 + idx) * 0.008
        const mat = mesh.material as T.MeshBasicMaterial
        mat.opacity = 0.14 + (Math.sin(phase + idx * 1.2) + 1) * 0.06
      })
      invalidate()
    }, 150)
    return () => window.clearInterval(timer)
  }, [visible, paused, vision.decorativePaused, steamGroup, invalidate])

  useLayoutEffect(() => {
    if (view === 'room' && controls.current) {
      const ratio = lastPercent.current / 100
      camera.zoom = zoom * ratio
      camera.updateProjectionMatrix()
    }
    syncMarkerPosition()
    syncTooltipPosition()
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, size.width, size.height, view, camera, invalidate])

  useEffect(() => {
    const orbit = controls.current
    if (!orbit) return
    const pose = (): Pose => ({ eye: camera.position.clone(), target: orbit.target.clone(), zoom: camera.zoom })
    const start = (to: Pose, duration: number, arrival?: 'room' | 'focused') => {
      orbit.enabled = false
      move.current = { from: pose(), to, start: performance.now(), duration: reducedMotion() ? 1 : duration, arrival }
      invalidate()
    }

    if (view === 'focusing') {
      if (!saved.current) saved.current = { ...pose(), zoom: camera.zoom / zoom }
      start({ eye: closePosition, target: displayCenter, zoom: closeZoom }, 920, 'focused')
    } else if (view === 'returning') {
      const target = saved.current ?? { eye: homePosition, target: roomCenter, zoom: 1 }
      start({ ...target, zoom: target.zoom * zoom }, 780, 'room')
    } else if (view === 'focused') {
      camera.zoom = closeZoom
      camera.updateProjectionMatrix()
      invalidate()
    } else {
      orbit.enabled = true
      saved.current = null
    }

    commandRef.current = command => {
      if (view !== 'room') return
      const p = pose()
      if (command === 'reset') start({ eye: homePosition, target: roomCenter, zoom }, 540)
      else {
        const current = move.current?.to.zoom ?? p.zoom
        start({ ...p, zoom: T.MathUtils.clamp(current * (command === 'closer' ? 1.2 : 1 / 1.2), zoom * .70, zoom * 1.85) }, 220)
      }
    }

    return () => {
      commandRef.current = null
      move.current = null
    }
  }, [view, zoom, closeZoom, commandRef, invalidate, camera])

  useFrame((_, delta) => {
    const now = performance.now()
    if (lastFrameAtRef.current > 0) {
      const elapsed = now - lastFrameAtRef.current
      if (elapsed > 0 && elapsed < 250) {
        frameAvgRef.current = frameAvgRef.current * 0.8 + elapsed * 0.2
      }
    }
    lastFrameAtRef.current = now

    const orbit = controls.current
    if (!orbit) return
    const animation = move.current
    if (animation) {
      const progress = Math.min(1, (now - animation.start) / animation.duration)
      const t = progress * progress * (3 - 2 * progress)
      camera.position.lerpVectors(animation.from.eye, animation.to.eye, t)
      orbit.target.lerpVectors(animation.from.target, animation.to.target, t)
      camera.zoom = T.MathUtils.lerp(animation.from.zoom, animation.to.zoom, t)
      camera.lookAt(orbit.target)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      if (progress < 1) invalidate()
      else {
        move.current = null
        if (animation.arrival) onArrive(animation.arrival)
        else orbit.enabled = true
      }
    }

    const glow = mood.monitor + (hover.current && view === 'room' ? .14 : 0)
    if (Math.abs(display.emissiveIntensity - glow) > .004) {
      display.emissiveIntensity = T.MathUtils.damp(display.emissiveIntensity, glow, 10, Math.min(delta, .05))
      invalidate()
    }

    if (view === 'room') {
      const percent = Math.round((camera.zoom / zoom) * 100)
      if (lastPercent.current !== percent) {
        lastPercent.current = percent
        onZoom(percent)
      }
      syncMarkerPosition()
      syncTooltipPosition()
    }

    if (now - lastMetricEmitRef.current > 520) {
      lastMetricEmitRef.current = now
      const frameMs = Math.max(1, Math.round(frameAvgRef.current * 10) / 10)
      vision.setSceneMetrics({
        renderFps: Math.min(120, Math.max(1, Math.round(1000 / frameMs))),
        frameTimeMs: frameMs,
        drawCalls: gl.info.render.calls,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
      })
    }
  })

  function setHover(value: boolean) {
    hover.current = value
    onMonitorHover?.(value)
    gl.domElement.style.cursor = (value || hoveredIdRef.current !== null) && view === 'room' ? 'pointer' : 'grab'
    invalidate()
  }

  function updateHoveredObject(id: InteractiveId | null) {
    if (hoveredIdRef.current === id) return
    hoveredIdRef.current = id
    onHoverInteractive?.(id)
    if (id) syncTooltipPosition()
    gl.domElement.style.cursor = (id !== null || hover.current) && view === 'room' ? 'pointer' : 'grab'
    invalidate()
  }

  return <>
    <hemisphereLight color={mood.sky} groundColor={mood.ground} intensity={mood.ambient * brightness} />
    <directionalLight ref={keyLightRef} position={mood.direction} color={sunlight} intensity={mood.sunPower * brightness} castShadow
      shadow-mapSize-width={1024} shadow-camera-left={-5} shadow-camera-right={5}
      shadow-mapSize-height={1024} shadow-camera-top={5} shadow-camera-bottom={-5}
      shadow-camera-near={.3} shadow-camera-far={20} shadow-bias={-.00035} shadow-normalBias={.017}
      shadow-intensity={mood.shadowStrength} shadow-radius={mood.shadowRadius} shadow-blurSamples={12}
      shadow-autoUpdate={false} />
    <directionalLight position={[4, 4, -4]} color={mood.fill} intensity={mood.fillPower * brightness} />
    <pointLight position={[.4, 2.85, -1.55]} color={warmColor} intensity={mood.ceiling * brightness} distance={4.2} />
    <pointLight position={[-1.65, 1.72, -1.48]} color={warmColor} intensity={deskLampOn ? mood.lamp * brightness : 0} distance={2.8} />
    <pointLight position={[.19, 2.46, -1.10]} color={warmColor} intensity={lightBarOn ? mood.bar * brightness : 0} distance={2.6} />

    <primitive
      object={room}
      onPointerMove={(event: { pointerType?: string; object: T.Object3D; stopPropagation: () => void }) => {
        if (event.pointerType === 'touch' || view !== 'room' || paused) return
        const id = findInteractiveId(event.object)
        if (id) event.stopPropagation()
        updateHoveredObject(id)
      }}
      onPointerOut={() => {
        updateHoveredObject(null)
      }}
      onClick={(event: { pointerType?: string; delta: number; object: T.Object3D; stopPropagation: () => void }) => {
        const maxDelta = event.pointerType === 'touch' || coarsePointer() ? 10 : 4
        if (event.delta > maxDelta || view !== 'room' || paused) return
        const id = findInteractiveId(event.object)
        if (!id) return
        event.stopPropagation()
        updateHoveredObject(null)
        onSelectInteractive?.(id)
      }}
    />

    <primitive
      object={monitor}
      onPointerMove={(event: { pointerType?: string; object: T.Object3D; stopPropagation: () => void }) => {
        if (event.pointerType === 'touch' || view !== 'room' || paused) return
        event.stopPropagation()
        const id = findInteractiveId(event.object)
        if (id === 'lighting_bar') {
          if (hover.current) setHover(false)
          updateHoveredObject('lighting_bar')
        } else {
          updateHoveredObject(null)
          if (!hover.current) setHover(true)
        }
      }}
      onPointerOut={() => {
        setHover(false)
        if (hoveredIdRef.current === 'lighting_bar') updateHoveredObject(null)
      }}
      onClick={(event: { pointerType?: string; delta: number; object: T.Object3D; stopPropagation: () => void }) => {
        const maxDelta = event.pointerType === 'touch' || coarsePointer() ? 10 : 4
        if (event.delta > maxDelta || view !== 'room' || paused) return
        event.stopPropagation()
        const id = findInteractiveId(event.object)
        if (id === 'lighting_bar') {
          updateHoveredObject(null)
          onSelectInteractive?.('lighting_bar')
          return
        }
        setHover(false)
        onFocusMonitor()
      }}
    >
      <Html
        transform
        distanceFactor={1}
        position={[0, 0.035, 0.147]}
        zIndexRange={[10, 0]}
        style={{ pointerEvents: paused ? 'none' : 'auto' }}
      >
        <MonitorOS vision={vision} onHoverChange={setHover} />
      </Html>
    </primitive>

    <OrbitControls
      ref={controls}
      makeDefault
      target={roomCenter}
      enabled={view === 'room' && !paused}
      enablePan={false}
      enableDamping
      dampingFactor={.11}
      rotateSpeed={.66}
      zoomSpeed={.75}
      touches={{ ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_ROTATE }}
      minAzimuthAngle={.08}
      maxAzimuthAngle={1.43}
      minPolarAngle={.64}
      maxPolarAngle={1.36}
      minZoom={zoom * .70}
      maxZoom={zoom * 1.85}
    />
  </>
}

export default function RoomScene(props: SceneProps) {
  const active = props.visible !== false && (!props.paused || props.vision.activeWorkspace === 'lighting_panel')
  const coarse = typeof window !== 'undefined' && coarsePointer()

  return (
    <Canvas
      orthographic
      frameloop={active ? 'demand' : 'never'}
      dpr={[1, coarse ? 1.25 : 1.7]}
      camera={{ position: homePosition.toArray(), zoom: 70, near: .1, far: 70 }}
      shadows={{ type: T.VSMShadowMap }}
      gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0)
        gl.toneMapping = T.ACESFilmicToneMapping
        gl.toneMappingExposure = 1.04
      }}
      aria-label="softlab interactive 3D vision room"
    >
      <SceneContent {...props} />
    </Canvas>
  )
}
