import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei/core/OrbitControls.js'
import type { ComponentRef } from 'react'
import * as T from 'three'
import { makeMonitor, makeRoom, monitorPosition, monitorYaw, monitorScale, lampPosition, barPosition } from './room'
import { disposeModel } from './geometry'
import { roomLight } from './lighting'
import { MonitorOS } from '../rooms/node_01/vision/MonitorOS'
import type { VisionContextValue } from '../rooms/node_01/vision/VisionContext'
import { INTERACTIVE_REGISTRY, type InteractiveId } from '../rooms/node_01/vision/interactions'
import { SpatialReconstructionController } from './SpatialReconstruction'
import { HoverHighlightController } from './HoverHighlight'
import type { ReconstructionStage } from '../transition/types'

export type View = 'room' | 'focusing' | 'focused' | 'returning'
export type RoomCommand = 'closer' | 'farther' | 'reset'

export interface ReconstructionProgressState {
  stage: ReconstructionStage
  progress: number
}

interface SceneProps {
  visible?: boolean
  paused?: boolean
  revealStage?: ReconstructionStage
  reconstructionRef?: RefObject<ReconstructionProgressState>
  view: View
  vision: VisionContextValue
  commandRef: RefObject<((command: RoomCommand) => void) | null>
  activeHotspotId?: InteractiveId | null
  onMonitorHover?: (hovered: boolean) => void
  onHoverInteractive?: (id: InteractiveId | null) => void
  onSelectInteractive?: (id: InteractiveId) => void
  onFocusMonitor: () => void
  onArrive: (view: 'focused' | 'room') => void
  onZoom: (percent: number) => void
  onReady: () => void
}

const roomCenter = new T.Vector3(0, 1.61, 0)
const homePosition = roomCenter.clone().add(new T.Vector3(8.8, 7.6, 10.8))
const entrancePosition = roomCenter.clone().add(new T.Vector3(10.1, 8.6, 12.2))
const displayCenter = new T.Vector3(...monitorPosition).add(new T.Vector3(Math.sin(monitorYaw) * .046 * monitorScale, 0, Math.cos(monitorYaw) * .046 * monitorScale))
const closePosition = displayCenter.clone().add(new T.Vector3(Math.sin(monitorYaw) * 1.12, .014, Math.cos(monitorYaw) * 1.12))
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
  revealStage = 'active',
  reconstructionRef,
  view,
  vision,
  commandRef,
  activeHotspotId = null,
  screenRef,
  domHoverSetterRef,
  onMonitorHover,
  onHoverInteractive,
  onSelectInteractive,
  onFocusMonitor,
  onArrive,
  onZoom,
  onReady,
}: SceneProps & {
  screenRef: RefObject<HTMLDivElement | null>
  domHoverSetterRef: RefObject<((hovered: boolean) => void) | null>
}) {
  const { camera: rawCamera, scene, size, invalidate, gl } = useThree()
  const camera = rawCamera as T.OrthographicCamera
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const move = useRef<Move | null>(null)
  const saved = useRef<Pose | null>(null)
  const hover = useRef(false)
  const hoveredIdRef = useRef<InteractiveId | null>(null)
  const lastPercent = useRef(100)

  const hemiLightRef = useRef<T.HemisphereLight>(null)
  const keyLightRef = useRef<T.DirectionalLight>(null)
  const fillLightRef = useRef<T.DirectionalLight>(null)
  const lampLightRef = useRef<T.PointLight>(null)
  const barLightRef = useRef<T.PointLight>(null)

  const { room, updateWindow, clockFace, lampBulb, laptopDisplay, steamGroup, secondaryDisplay, cabinetLighting, shelfWash } = useMemo(makeRoom, [])
  const { monitor, display, lightBarStrip } = useMemo(makeMonitor, [])
  const projected = useMemo(() => new T.Vector3(), [])
  const reconControllerRef = useRef<SpatialReconstructionController | null>(null)
  const hoverHighlightRef = useRef<HoverHighlightController | null>(null)

  const screenCorners = useMemo(() => [
    new T.Vector3(-.805, .43, .046), new T.Vector3(.805, .43, .046), new T.Vector3(-.805, -.43, .046),
  ].map(v => monitor.localToWorld(v)), [monitor])
  const screenPoints = useMemo(() => screenCorners.map(() => new T.Vector2()), [screenCorners])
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
  const entranceStartedRef = useRef(false)
  const entranceDoneRef = useRef(revealStage === 'active')
  const readyNotifiedRef = useRef(false)

  const isPortrait = size.width < size.height && size.width < 680
  const zoom = Math.min(size.width * (isPortrait ? .968 : .93) / 10.08, size.height * .95 / 9.60)
  const closeZoom = Math.min(size.width * (isPortrait ? .92 : .84) / (1.71 * monitorScale),
    size.height * .81 / (.98 * monitorScale))

  useEffect(() => {
    const controller = new HoverHighlightController(scene, room, monitor)
    hoverHighlightRef.current = controller
    invalidate()
    return () => {
      controller.dispose()
      hoverHighlightRef.current = null
      keyLightRef.current?.shadow?.map?.dispose()
      keyLightRef.current?.shadow?.mapPass?.dispose()
      disposeModel(room)
      disposeModel(monitor)
      gl.renderLists.dispose()
      gl.dispose()
      gl.forceContextLoss()
      gl.domElement.style.cursor = ''
    }
  }, [scene, room, monitor, gl, invalidate])

  // Sync subtle 3D highlight when activeHotspotId changes (hover or keyboard focus)
  useEffect(() => {
    const canHighlight = visible && view === 'room' && !paused && revealStage === 'active'
    hoverHighlightRef.current?.setHovered(canHighlight ? activeHotspotId : null)
    invalidate()
  }, [activeHotspotId, visible, view, paused, revealStage, invalidate])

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
    secondaryDisplay.emissiveIntensity = .3 + mood.monitor * .66
    invalidate()
  }, [vision.daypart, mood, gl, laptopDisplay, secondaryDisplay, updateWindow, invalidate])

  useLayoutEffect(() => {
    shelfWash.emissiveIntensity = mood.shelf * brightness
    cabinetLighting.emissiveIntensity = mood.ceiling * brightness
    lampBulb.emissive.copy(warmColor)
    lampBulb.emissiveIntensity = deskLampOn ? mood.lamp * brightness : .025
    lightBarStrip.emissive.copy(warmColor)
    lightBarStrip.emissiveIntensity = lightBarOn ? mood.bar * brightness : .025
    invalidate()
  }, [mood, lightBarOn, deskLampOn, brightness, warmColor, lampBulb, lightBarStrip, shelfWash, cabinetLighting, invalidate])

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

  // Spatial Reconstruction lifecycle: non-destructive overlay & material restoration.
  useEffect(() => {
    if (revealStage === 'active') {
      if (reconControllerRef.current) {
        reconControllerRef.current.dispose()
        reconControllerRef.current = null
      }
      // Restore exact lighting preset values after reconstruction completes.
      if (hemiLightRef.current) hemiLightRef.current.intensity = mood.ambient * brightness
      if (keyLightRef.current) {
        keyLightRef.current.intensity = mood.sunPower * brightness
        keyLightRef.current.shadow.intensity = mood.shadowStrength
      }
      if (fillLightRef.current) fillLightRef.current.intensity = mood.fillPower * brightness
      if (lampLightRef.current) lampLightRef.current.intensity = deskLampOn ? mood.lamp * brightness : 0
      if (barLightRef.current) barLightRef.current.intensity = lightBarOn ? mood.bar * brightness : 0
      shelfWash.emissiveIntensity = mood.shelf * brightness
      cabinetLighting.emissiveIntensity = mood.ceiling * brightness
      lampBulb.emissiveIntensity = deskLampOn ? mood.lamp * brightness : 0.025
      lightBarStrip.emissiveIntensity = lightBarOn ? mood.bar * brightness : 0.025
      laptopDisplay.emissiveIntensity = mood.laptop
      secondaryDisplay.emissiveIntensity = 0.3 + mood.monitor * 0.66
      display.emissiveIntensity = mood.monitor
      gl.toneMappingExposure = mood.exposure
      if (screenRef.current) screenRef.current.style.opacity = '1'
      invalidate()
      return
    }

    if (!reconControllerRef.current) {
      reconControllerRef.current = new SpatialReconstructionController(scene, room, monitor, coarsePointer())
    }
    invalidate()
  }, [
    revealStage,
    scene,
    room,
    monitor,
    mood,
    brightness,
    deskLampOn,
    lightBarOn,
    shelfWash,
    cabinetLighting,
    lampBulb,
    lightBarStrip,
    laptopDisplay,
    secondaryDisplay,
    display,
    gl,
    screenRef,
    invalidate,
  ])

  useEffect(() => {
    return () => {
      if (reconControllerRef.current) {
        reconControllerRef.current.dispose()
        reconControllerRef.current = null
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (view === 'room' && controls.current && entranceDoneRef.current) {
      const ratio = lastPercent.current / 100
      camera.zoom = zoom * ratio
      camera.updateProjectionMatrix()
    }
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, size.width, size.height, view, camera, invalidate])

  // Subtle architectural camera glide during Spatial Reconstruction -> exact homePosition.
  useEffect(() => {
    const orbit = controls.current
    if (!orbit) return
    if ((revealStage === 'hidden' || revealStage === 'wireframe') && !entranceStartedRef.current && !reducedMotion()) {
      camera.position.copy(entrancePosition)
      orbit.target.copy(roomCenter)
      camera.zoom = zoom * 0.92
      camera.lookAt(roomCenter)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      orbit.enabled = false
      invalidate()
      return
    }
    if ((revealStage === 'materials' || revealStage === 'lighting') && !entranceStartedRef.current) {
      entranceStartedRef.current = true
      if (reducedMotion()) {
        entranceDoneRef.current = true
        camera.position.copy(homePosition)
        orbit.target.copy(roomCenter)
        camera.zoom = zoom
        camera.lookAt(roomCenter)
        camera.updateProjectionMatrix()
        invalidate()
        return
      }
      orbit.enabled = false
      move.current = {
        from: {
          eye: camera.position.clone(),
          target: orbit.target.clone(),
          zoom: camera.zoom,
        },
        to: { eye: homePosition, target: roomCenter, zoom },
        start: performance.now(),
        duration: 1320,
      }
      invalidate()
      return
    }
    if (revealStage === 'active') {
      entranceDoneRef.current = true
      if (!move.current && view === 'room' && !paused) {
        orbit.enabled = true
      }
      invalidate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealStage, zoom, view, paused, camera, invalidate])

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
      orbit.enabled = revealStage === 'active'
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
    if (!readyNotifiedRef.current) {
      readyNotifiedRef.current = true
      onReady()
    }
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
        entranceDoneRef.current = true
        if (animation.arrival) onArrive(animation.arrival)
        else if (revealStage === 'active') orbit.enabled = true
      }
    }

    // Drive Spatial Reconstruction shader/material/lighting sweep without React re-renders.
    if (revealStage !== 'active' && reconControllerRef.current) {
      const recon = reconstructionRef?.current ?? { stage: revealStage, progress: 0 }
      const cal = reconControllerRef.current.update(recon.stage, recon.progress)
      if (hemiLightRef.current) hemiLightRef.current.intensity = mood.ambient * brightness * cal.lightScale
      if (keyLightRef.current) {
        keyLightRef.current.intensity = mood.sunPower * brightness * cal.lightScale
        keyLightRef.current.shadow.intensity = mood.shadowStrength * cal.shadowScale
      }
      if (fillLightRef.current) fillLightRef.current.intensity = mood.fillPower * brightness * cal.lightScale
      if (lampLightRef.current) lampLightRef.current.intensity = deskLampOn ? mood.lamp * brightness * cal.emissiveScale : 0
      if (barLightRef.current) barLightRef.current.intensity = lightBarOn ? mood.bar * brightness * cal.emissiveScale : 0
      shelfWash.emissiveIntensity = mood.shelf * brightness * cal.emissiveScale
      cabinetLighting.emissiveIntensity = mood.ceiling * brightness * cal.emissiveScale
      lampBulb.emissiveIntensity = (deskLampOn ? mood.lamp * brightness : 0.025) * cal.emissiveScale
      lightBarStrip.emissiveIntensity = (lightBarOn ? mood.bar * brightness : 0.025) * cal.emissiveScale
      laptopDisplay.emissiveIntensity = mood.laptop * cal.emissiveScale
      secondaryDisplay.emissiveIntensity = (0.3 + mood.monitor * 0.66) * cal.emissiveScale
      if (screenRef.current) {
        screenRef.current.style.opacity = String(cal.screenOpacity)
      }
      invalidate()
    }

    // Orthographic projection is affine. Map the live 644 × 344 DOM surface
    // onto three bezel corners, keeping the OS in the app's own React root.
    if (screenRef.current) {
      camera.updateMatrixWorld()
      for (let i = 0; i < screenCorners.length; i++) {
        projected.copy(screenCorners[i]).project(camera)
        screenPoints[i].set((projected.x + 1) * size.width / 2, (1 - projected.y) * size.height / 2)
      }
      const [origin, right, bottom] = screenPoints
      const a = (right.x - origin.x) / 644, b = (right.y - origin.y) / 644
      const c = (bottom.x - origin.x) / 344, d = (bottom.y - origin.y) / 344
      screenRef.current.style.transform = `matrix(${a},${b},${c},${d},${origin.x},${origin.y})`
    }

    const glow = (mood.monitor + (hover.current && view === 'room' ? .14 : 0)) * (revealStage === 'active' ? 1 : 0.4)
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
    }

    if (now - lastMetricEmitRef.current > 650 && (vision.expanded || vision.activeWorkspace === 'dev_terminal')) {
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
    if (value) {
      hoveredIdRef.current = 'main_computer'
      onHoverInteractive?.('main_computer')
    } else if (hoveredIdRef.current === 'main_computer') {
      hoveredIdRef.current = null
      onHoverInteractive?.(null)
    }
    hoverHighlightRef.current?.setHovered(view === 'room' && !paused && revealStage === 'active' ? hoveredIdRef.current : null)
    gl.domElement.style.cursor = (value || hoveredIdRef.current !== null) && view === 'room' ? 'pointer' : 'grab'
    invalidate()
  }

  domHoverSetterRef.current = setHover

  function updateHoveredObject(id: InteractiveId | null) {
    if (hoveredIdRef.current === id) return
    hoveredIdRef.current = id
    onHoverInteractive?.(id)
    hoverHighlightRef.current?.setHovered(view === 'room' && !paused && revealStage === 'active' ? id : null)
    gl.domElement.style.cursor = (id !== null || hover.current) && view === 'room' ? 'pointer' : 'grab'
    invalidate()
  }

  return <>
    <hemisphereLight ref={hemiLightRef} color={mood.sky} groundColor={mood.ground} intensity={mood.ambient * brightness} />
    <directionalLight ref={keyLightRef} position={mood.direction} color={sunlight} intensity={mood.sunPower * brightness} castShadow
      shadow-mapSize-width={coarsePointer() ? 512 : 1024} shadow-camera-left={-5.6} shadow-camera-right={5.6}
      shadow-mapSize-height={coarsePointer() ? 512 : 1024} shadow-camera-top={5.6} shadow-camera-bottom={-5.6}
      shadow-camera-near={.3} shadow-camera-far={20} shadow-bias={-.00035} shadow-normalBias={.017}
      shadow-intensity={mood.shadowStrength} shadow-radius={mood.shadowRadius} shadow-blurSamples={12}
      shadow-autoUpdate={false} />
    <directionalLight ref={fillLightRef} position={[4, 4, -4]} color={mood.fill} intensity={mood.fillPower * brightness} />
    <pointLight ref={lampLightRef} position={[lampPosition[0] + .12, lampPosition[1] + .40, lampPosition[2]]} color={warmColor} intensity={deskLampOn ? mood.lamp * brightness : 0} distance={2.8} />
    <pointLight ref={barLightRef} position={barPosition} color={warmColor} intensity={lightBarOn ? mood.bar * brightness : 0} distance={2.6} />

    <primitive
      object={room}
      onPointerMove={(event: { pointerType?: string; object: T.Object3D; point: T.Vector3; stopPropagation: () => void }) => {
        if (event.pointerType === 'touch' || view !== 'room' || paused || revealStage !== 'active') return
        const id = findInteractiveId(event.object)
        if (id) event.stopPropagation()
        updateHoveredObject(id)
      }}
      onPointerOut={() => {
        updateHoveredObject(null)
      }}
      onClick={(event: { pointerType?: string; delta: number; object: T.Object3D; point: T.Vector3; stopPropagation: () => void }) => {
        const maxDelta = event.pointerType === 'touch' || coarsePointer() ? 8 : 4
        if (event.delta > maxDelta || view !== 'room' || paused || revealStage !== 'active') return
        const id = findInteractiveId(event.object)
        if (!id) return
        event.stopPropagation()
        updateHoveredObject(null)
        onSelectInteractive?.(id)
      }}
    />

    <primitive
      object={monitor}
      onPointerMove={(event: { pointerType?: string; object: T.Object3D; point: T.Vector3; stopPropagation: () => void }) => {
        if (event.pointerType === 'touch' || view !== 'room' || paused || revealStage !== 'active') return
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
      onClick={(event: { pointerType?: string; delta: number; object: T.Object3D; point: T.Vector3; stopPropagation: () => void }) => {
        const maxDelta = event.pointerType === 'touch' || coarsePointer() ? 8 : 4
        if (event.delta > maxDelta || view !== 'room' || paused || revealStage !== 'active') return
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
    />

    <OrbitControls
      ref={controls}
      makeDefault
      target={roomCenter}
      enabled={view === 'room' && !paused && revealStage === 'active'}
      onStart={() => {
        updateHoveredObject(null)
        setHover(false)
      }}
      enablePan={false}
      enableDamping
      dampingFactor={.11}
      rotateSpeed={.66}
      zoomSpeed={.75}
      touches={{ ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_ROTATE }}
      minAzimuthAngle={.08}
      maxAzimuthAngle={1.43}
      minPolarAngle={.88}
      maxPolarAngle={1.36}
      minZoom={zoom * .70}
      maxZoom={zoom * 1.85}
    />
  </>
}

export default function RoomScene(props: SceneProps) {
  const screenRef = useRef<HTMLDivElement>(null)
  const domHoverSetterRef = useRef<((hovered: boolean) => void) | null>(null)
  const active = !props.paused || props.vision.activeWorkspace === 'lighting_panel'
  const coarse = typeof window !== 'undefined' && coarsePointer()

  return (<>
    <Canvas
      orthographic
      frameloop={active ? 'demand' : 'never'}
      dpr={[1, coarse ? 1.25 : 1.7]}
      camera={{ position: homePosition.toArray(), zoom: 70, near: .1, far: 70 }}
      shadows={{ type: T.VSMShadowMap }}
      gl={{ alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: true }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0)
        gl.toneMapping = T.ACESFilmicToneMapping
        gl.toneMappingExposure = 1.04
      }}
      aria-label="softlab interactive 3D workspace"
    >
      <SceneContent {...props} screenRef={screenRef} domHoverSetterRef={domHoverSetterRef} />
    </Canvas>
    <div className="monitor-surface" ref={screenRef} inert={props.paused || props.visible === false}>
      <MonitorOS
        vision={props.vision}
        onHoverChange={hovered => {
          domHoverSetterRef.current?.(hovered)
        }}
      />
    </div>
  </>)
}
