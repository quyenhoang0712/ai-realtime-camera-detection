import * as T from 'three'
import type { InteractiveId } from './interactions'

export type AnnotationAlign = 'top' | 'bottom' | 'left' | 'right'

export interface HotspotCandidate {
  id: InteractiveId
  x: number
  y: number
  priority: number
  emphasized: boolean
}

export function resolveAnnotationPlacement(
  x: number,
  y: number,
  viewportW: number,
  viewportH: number,
): AnnotationAlign {
  if (x > viewportW - 185) return 'left'
  if (x < 185) return 'right'
  if (y < 96) return 'bottom'
  if (y > viewportH - 64) return 'top'
  return 'top'
}

/**
 * Prevents idle hotspot dots from stacking on top of each other when zoomed out
 * or viewed from shallow angles. Emphasized (hovered/focused) items always win.
 */
export function resolveMarkerOverlaps(
  candidates: readonly HotspotCandidate[],
  minDistPx = 28,
): Set<InteractiveId> {
  const sorted = [...candidates].sort((a, b) => {
    const scoreA = a.priority + (a.emphasized ? 1000 : 0)
    const scoreB = b.priority + (b.emphasized ? 1000 : 0)
    return scoreB - scoreA
  })

  const kept: HotspotCandidate[] = []
  const minDistSq = minDistPx * minDistPx

  for (const cand of sorted) {
    const collides = kept.some(other => {
      const dx = cand.x - other.x
      const dy = cand.y - other.y
      return dx * dx + dy * dy < minDistSq
    })
    if (!collides || cand.emphasized) {
      kept.push(cand)
    }
  }

  return new Set(kept.map(k => k.id))
}

function isGlassMesh(obj: T.Object3D): boolean {
  if (!('isMesh' in obj && (obj as T.Mesh).isMesh)) return false
  const mats = Array.isArray((obj as T.Mesh).material)
    ? ((obj as T.Mesh).material as T.Material[])
    : [(obj as T.Mesh).material as T.Material]
  return mats.every(mat => {
    if (!mat) return false
    if ('transmission' in mat && typeof (mat as T.MeshPhysicalMaterial).transmission === 'number') {
      if ((mat as T.MeshPhysicalMaterial).transmission > 0.1) return true
    }
    return Boolean(mat.transparent && mat.opacity < 0.85)
  })
}

function belongsToInteractive(obj: T.Object3D, targetId: InteractiveId): boolean {
  let cursor: T.Object3D | null = obj
  while (cursor) {
    if (cursor.userData?.interactiveId === targetId) return true
    cursor = cursor.parent
  }
  return false
}

const rayOriginTemp = new T.Vector3()
const viewDirTemp = new T.Vector3()

/**
 * Tests orthographic camera occlusion for a world anchor against opaque room/furniture
 * meshes, skipping transparent glass and the target interactive object itself.
 */
export function isAnchorOccluded(
  raycaster: T.Raycaster,
  camera: T.Camera,
  anchor: T.Vector3,
  targetId: InteractiveId,
  roots: readonly T.Object3D[],
): boolean {
  camera.getWorldDirection(viewDirTemp)
  const backDist = 14
  rayOriginTemp.copy(anchor).addScaledVector(viewDirTemp, -backDist)
  raycaster.set(rayOriginTemp, viewDirTemp)
  raycaster.far = backDist - 0.18

  const hits = raycaster.intersectObjects(roots as T.Object3D[], true)
  for (const hit of hits) {
    if (!hit.object.visible) continue
    if (isGlassMesh(hit.object)) continue
    if (belongsToInteractive(hit.object, targetId)) continue
    return true
  }
  return false
}
