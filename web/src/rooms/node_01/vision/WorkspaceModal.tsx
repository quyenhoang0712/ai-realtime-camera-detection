import { useCallback, useEffect, useRef, useState } from 'react'
import { useVision } from './VisionContext'
import { HandCamera } from './tabs/CameraTab'

export function WorkspaceModal() {
  const { expanded, setExpanded, lang, escapeGhost } = useVision()
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const keepStudio = useRef(false)
  const [native, setNative] = useState(false)
  const [notice, setNotice] = useState('')
  const leave = useCallback(() => setExpanded(false), [setExpanded])

  useEffect(() => {
    if (!expanded) return
    dialog.current?.showModal()
    let owned = false
    function changed() {
      const active = document.fullscreenElement === surface.current && Boolean(surface.current)
      if (owned && !active && !keepStudio.current && !escapeGhost()) leave()
      owned = active
      keepStudio.current = false
      setNative(active)
    }
    document.addEventListener('fullscreenchange', changed)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      setNative(false)
      setNotice('')
      keepStudio.current = false
    }
  }, [expanded, leave, escapeGhost])

  async function toggleNative() {
    try {
      if (native) {
        keepStudio.current = true
        await document.exitFullscreen()
      } else {
        await surface.current?.requestFullscreen()
      }
    } catch {
      keepStudio.current = false
      setNotice(lang === 'vi' ? 'Trình duyệt đang dùng chế độ toàn màn hình trong ứng dụng.' : 'Using in-app fullscreen on this browser.')
    }
  }
  if (!expanded) return null
  return <dialog ref={dialog} className="vision-mode" aria-label="Fullscreen Vision Mode"
    onCancel={e => { e.preventDefault(); if (!escapeGhost()) leave() }}
    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); if (!escapeGhost()) leave() } }}>
    <div className="vision-surface" ref={surface}>
      <HandCamera studio native={native} onFullscreen={toggleNative} onLeave={leave} />
      {notice && <p className="vision-notice" role="status">{notice}</p>}
    </div>
  </dialog>
}
