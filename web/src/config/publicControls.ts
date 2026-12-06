import { useSyncExternalStore } from 'react'
import type { PublicControls, ToolSwitch } from './controlTypes'

type Snapshot = { controls: PublicControls; revision: number; state: 'loading' | 'ready' | 'error' }
let snapshot: Snapshot = { controls: {}, revision: -1, state: 'loading' }
const listeners = new Set<() => void>()
let timer = 0
let sequence = 0

export async function refreshPublicControls() {
  const request = ++sequence
  try {
    const response = await fetch('/api/site/config', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error()
    const { controls, revision } = await response.json()
    if (!controls || !Number.isInteger(revision)) throw new Error()
    if (request !== sequence || (snapshot.state === 'ready' && snapshot.revision === revision)) return
    snapshot = { state: 'ready', controls, revision }
  } catch {
    if (request !== sequence || snapshot.state === 'error') return
    snapshot = { ...snapshot, state: 'error' }
  }
  listeners.forEach(listener => listener())
}
function whenVisible() {
  if (!document.hidden) void refreshPublicControls()
}
function subscribe(listener: () => void) {
  if (!listeners.size) {
    whenVisible()
    timer = window.setInterval(whenVisible, 30000)
    window.addEventListener('focus', whenVisible)
    document.addEventListener('visibilitychange', whenVisible)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      clearInterval(timer)
      window.removeEventListener('focus', whenVisible)
      document.removeEventListener('visibilitychange', whenVisible)
    }
  }
}
export const usePublicControls = () => useSyncExternalStore(subscribe, () => snapshot)
export function workspaceAvailable(config: Snapshot) {
  return config.state === 'ready' && !config.controls.maintenance && config.controls.node_01 !== false
}
export function toolAvailable(controls: PublicControls, id: string) {
  return controls[id as ToolSwitch] !== false
}
